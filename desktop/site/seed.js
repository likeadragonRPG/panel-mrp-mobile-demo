// 僅存本分頁。由同一組交易函式依日期重播產生，確保各模組數字一致。
import {emptyState,mutate,suggestions,addWorkdays,position,fromQ} from './core.js'

const CUSTOMERS=[
  ['C01','範例客戶甲','輸送設備'],['C02','範例客戶乙','食品機械'],['C03','範例客戶丙','水處理'],
  ['C04','範例客戶丁','空調工程'],['C05','範例客戶戊','包裝機械'],['C06','範例客戶己','倉儲自動化']
]
// 盤型與材料表來自引擎的 panelTypes，這裡只加示範說明
const TYPES=[
  ['PNL-A','輸送線用，繼電器控制'],['PNL-B','含 PLC 與人機介面'],['PNL-C','變頻器驅動泵浦'],
  ['PNL-D','雙機交替，接觸器啟動'],['PNL-E','銅排配電，含電表']
]
const OPENING={'TB-25':150,'TB-END':60,'RY-24':200,'MCB-10':30,'PSU-24':30,'DIN-35':40,'DUCT-40':60,'W-075':600,'W-20':100,'MK-TUBE':50,
  'MC-18':20,'OL-18':20,'MCCB-100':10,'VFD-22':6,'PLC-16':8,'HMI-07':6,'PB-22':60,'PL-22':80,'FAN-12':12,'MTR-3P':4,'BUS-CU':10}
// 建立日、客戶、盤型、盤數、交期、完工日
const HISTORY=[
  ['2026-10-01','C01','PNL-A',10,'2026-10-12','2026-10-09'],
  ['2026-10-05','C02','PNL-E',6,'2026-10-16','2026-10-15'],
  ['2026-10-08','C03','PNL-B',4,'2026-10-22','2026-10-23'],
  ['2026-10-14','C04','PNL-C',8,'2026-10-28','2026-10-27'],
  ['2026-10-20','C05','PNL-A',12,'2026-11-03','2026-11-02'],
  ['2026-10-26','C06','PNL-D',2,'2026-11-06','2026-11-10'],
  ['2026-11-02','C01','PNL-E',10,'2026-11-13','2026-11-12'],
  ['2026-11-06','C02','PNL-B',5,'2026-11-20','2026-11-19'],
  ['2026-11-11','C03','PNL-A',8,'2026-11-24','2026-11-24'],
  ['2026-11-17','C04','PNL-C',6,'2026-11-27','2026-12-01'],
  ['2026-11-23','C05','PNL-D',3,'2026-12-04','2026-12-03'],
  ['2026-11-27','C06','PNL-A',15,'2026-12-10','2026-12-09'],
  ['2026-12-01','C01','PNL-B',3,'2026-12-11','2026-12-11'],
  ['2026-12-04','C02','PNL-E',7,'2026-12-15','2026-12-16'],
  ['2026-12-08','C03','PNL-C',5,'2026-12-18','2026-12-17']
]

export function seedDemo(){
  const s=emptyState('2026-10-01')
  const run=(action,payload)=>mutate(s,action,payload)
  for(const [id,name,industry] of CUSTOMERS)run('addCustomer',{id,name,industry})
  for(const [code,note] of TYPES)run('addType',{code,note})
  for(const [code,qty] of Object.entries(OPENING))run('openStock',{code,qty})

  const events=[],ids={},owned={}
  const on=(date,fn)=>events.push({date,fn})
  const quote=(key,[customerId,typeCode,qty,due],extra={})=>{
    ids[key]=run('addOrder',{customerId,typeCode,qty,due,...extra})
    run('lockQuote',{id:ids[key]})
  }
  const accept=key=>run('acceptOrder',{id:ids[key]})
  // 缺料轉請購並核准；回傳本次開出的採購單，供之後到貨。
  const buy=(key,approve=true)=>{
    if(!suggestions(s).length)return
    run('requestAllShortage')
    if(!approve)return
    owned[key]=s.prs.filter(p=>p.status==='待核').map(p=>run('approveRequest',{id:p.id}))
  }
  const arrive=key=>{
    for(const poId of owned[key]||[])if(s.pos.find(p=>p.id===poId&&p.received<p.qty))run('receive',{poId})
  }
  const kit=key=>{
    if(Object.values(position(s).byOrder[ids[key]].lines).some(x=>x.reserved>0))run('issueKit',{orderId:ids[key]})
  }

  HISTORY.forEach(([created,customerId,typeCode,qty,due,done],i)=>{
    const key='H'+i
    on(created,()=>{quote(key,[customerId,typeCode,qty,due]);accept(key);buy(key)})
    on(addWorkdays(created,3),()=>{arrive(key);kit(key)})
    on(done,()=>{arrive(key);kit(key);run('completeOrder',{id:ids[key]})})
  })
  // 備庫：線材與導軌一次多買，之後的工單才有現貨可留。
  on('2026-11-30',()=>{
    owned.buffer=[['W-075',400],['W-20',100],['DIN-35',20],['DUCT-40',30],['RY-24',60]].map(([code,qty])=>
      run('approveRequest',{id:run('requestMaterial',{code,qty})}))
  })
  on('2026-12-03',()=>arrive('buffer'))

  on('2026-12-10',()=>{quote('P1',['C04','PNL-A',10,'2026-12-24']);accept('P1');buy('P1')})
  on('2026-12-11',()=>{quote('P2',['C05','PNL-B',4,'2026-12-29']);accept('P2');buy('P2')})
  on('2026-12-14',()=>{arrive('P1');kit('P1');quote('P3',['C06','PNL-E',8,'2026-12-30']);accept('P3');buy('P3')})
  on('2026-12-15',()=>{
    quote('P4',['C01','PNL-A',5,'2026-12-23'],{rush:true,note:'客戶產線停機，要求提前'});accept('P4');buy('P4')
    quote('P5',['C02','PNL-D',2,'2026-12-31']);accept('P5');buy('P5')
  })
  on('2026-12-16',()=>{
    arrive('P2')
    for(const [code,qty] of [['TB-25',20],['RY-24',40],['MCB-10',8],['PLC-16',4],['DIN-35',6]])run('issue',{orderId:ids.P2,code,qty})
    quote('P6',['C03','PNL-C',10,'2027-01-06']);accept('P6');buy('P6',false)
  })
  on('2026-12-17',()=>{
    arrive('P3')
    quote('P7',['C05','PNL-A',20,'2027-01-08']);accept('P7')
    quote('Q1',['C04','PNL-B',6,'2027-01-12'])
  })
  on('2026-12-18',()=>{
    arrive('P4')
    // 在途的空壓站控制盤用料先到一部分
    const po=s.pos.find(p=>owned.P5?.includes(p.id)&&p.code==='W-075')
    if(po)run('receive',{poId:po.id,qty:Math.min(40,fromQ(po.qty-po.received))})
    quote('Q2',['C06','PNL-E',12,'2027-01-15'])
    quote('Q3',['C01','PNL-C',3,'2027-01-14'])
    run('reviseBom',{code:'PNL-C',per:8})
    ids.D1=run('addOrder',{customerId:'C03',typeCode:'PNL-C',qty:4,due:'2027-01-20',note:'等工程確認新版材料表'})
  })
  on('2026-12-21',()=>{
    ids.D2=run('addOrder',{customerId:'C02',typeCode:'PNL-D',qty:1,due:'2027-01-22'})
    run('trialPlan',{})
    run('confirmPlan')
  })

  events.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)
  for(const e of events){
    run('setToday',{date:e.date})
    e.fn()
  }
  s.plan.previous=null
  return s
}
