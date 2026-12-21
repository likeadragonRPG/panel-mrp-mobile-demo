export const brand='SUXI.AI. Ver.1.0'
export function initial(){
  return {revision:1, panels:10, per:6, confirmed:true, versions:[], accepted:false,
    ordered:0, received:0, issued:0, history:[]}
}

const r1=x=>Math.round(x*10)/10
// 料件主檔：料號、品名、單價、損耗百分比、估料用可用量、包裝、在途、安全量、單位。全為虛構
const part=(code,name,price,loss=0,free=0,pack=1,incoming=0,safety=0,unit=loss?'米':'個')=>
  ({code,name,price,loss,free,pack,incoming,safety,unit})
export const catalog=[
  part('TB-25','端子台',8.5,0,30),part('TB-END','端子止擋',6,0,30),
  part('RY-24','繼電器',95,0,30,1,20),part('MCB-10','斷路器',180,0,12),
  part('PSU-24','電源供應器',620,0,6,1,0,0,'台'),part('DIN-35','鋁導軌',45,3,18.4,2),
  part('DUCT-40','配線槽',60,3,14,2),part('W-075','控制線',4.2,5,159,100),
  part('W-20','電源線',9.8,5,60,100),part('MK-TUBE','線號套管',3,10,30,50,0,10),
  part('MC-18','電磁接觸器',320,0,16),part('OL-18','熱過載電驛',210,0,12),
  part('MCCB-100','無熔絲開關',1250,0,6),part('VFD-22','變頻器',4800,0,3,1,0,0,'台'),
  part('PLC-16','可程式控制器',3600,0,4,1,0,0,'台'),part('HMI-07','人機介面',5200,0,2,1,0,0,'台'),
  part('PB-22','按鈕開關',45,0,40,10),part('PL-22','指示燈',38,0,40,10),
  part('FAN-12','散熱風扇',260,0,8),part('MTR-3P','多功能電表',1500,0,5),
  part('BUS-CU','銅排',380,3,12)
]

// 各盤型獨立材料表：箱體費、組配工時、測試費、每盤每站分鐘數、[料號, 每盤用量]。第一列是主料（內建盤型為端子台）
const panel=(code,name,box,hours,test,minutes,lines)=>({code,name,box,hours,test,minutes,revision:1,lines})
export const panelTypes=[
  panel('PNL-A','標準控制盤 A',3500,12,500,96,[['TB-25',6],['TB-END',2],['RY-24',8],['MCB-10',1],['PSU-24',1],
    ['DIN-35',1.2],['DUCT-40',2.4],['W-075',26],['W-20',3],['MK-TUBE',1.3]]),
  panel('PNL-B','包裝機控制盤 B',4200,16,800,96,[['TB-25',6],['TB-END',2],['RY-24',12],['MCB-10',2],['PSU-24',1],
    ['PLC-16',1],['HMI-07',1],['PB-22',6],['PL-22',6],['DIN-35',1.5],['DUCT-40',3],['W-075',38],['W-20',4],['MK-TUBE',1.9]]),
  panel('PNL-C','泵浦控制盤 C',5200,14,900,120,[['TB-25',6],['TB-END',2],['MCB-10',1],['MCCB-100',1],['MC-18',2],
    ['OL-18',2],['VFD-22',1],['PB-22',4],['PL-22',4],['FAN-12',1],['DIN-35',1],['DUCT-40',2],['W-075',18],['W-20',9],['MK-TUBE',1]]),
  panel('PNL-D','空壓站控制盤 D',4800,18,700,96,[['TB-25',8],['TB-END',4],['RY-24',4],['MCB-10',2],['MC-18',3],
    ['OL-18',3],['PSU-24',1],['PLC-16',1],['PL-22',8],['FAN-12',2],['DIN-35',1.8],['DUCT-40',3.2],['W-075',32],['W-20',12],['MK-TUBE',1.6]]),
  panel('PNL-E','低壓配電盤 E',7800,10,1200,144,[['TB-25',4],['MCCB-100',3],['MCB-10',6],['MTR-3P',1],['PL-22',3],
    ['BUS-CU',2.4],['DIN-35',0.8],['W-20',14],['MK-TUBE',0.6]])
]
const hourly=450

// 工單的材料表：自帶（匯入或工廠指定）優先，其次內建盤型，預設控制盤 A
export const bomOf=s=>s.bom??panelTypes.find(t=>t.code===s.type)??panelTypes[0]
export const partOf=(s,code)=>bomOf(s).parts?.[code]??catalog.find(p=>p.code===code)
export const primaryOf=s=>bomOf(s).lines[0][0]
export function primaryInfo(s){
  const code=primaryOf(s),p=partOf(s,code)
  return {code,name:code==='TB-25'?'端子':p.name,unit:p.unit}
}
// 主料用量可由「變更端子」調整，記在 s.per
export function eachOf(s,code){
  const lines=bomOf(s).lines
  return code===lines[0][0]?s.per??lines[0][1]:lines.find(x=>x[0]===code)?.[1]
}
// 指定盤型的起始狀態。其餘料各有一份留料帳
export function start(type,meta={}){
  return {...initial(),...meta,type:type.code,bom:type,per:type.lines[0][1],
    lines:Object.fromEntries(type.lines.slice(1).map(([code])=>[code,{ordered:0,received:0,issued:0}]))}
}

// 需求含損耗。有損耗的料進位到小數一位，沒有損耗的進位到整數。每盤用量取到小數三位
export function demandOf(each,n,loss){
  const scale=loss?10:1
  return Math.ceil(Math.round(each*1000)*n*(100+loss)*scale/100000)/scale
}
export const needOf=(s,code)=>demandOf(eachOf(s,code),s.panels,partOf(s,code).loss)

// 建議訂計入安全量、可用、在途，再按包裝進位
export function suggest(demand,{free,pack=1,incoming=0,safety=0}){
  return Math.ceil(Math.max(0,Math.round((demand+safety-free-incoming)*10))/(10*pack))*pack
}

// 某料在這張單的留料帳。主料記在工單本身，其餘在 s.lines。沒有帳表示這張單不追蹤該料
const slot=(s,code)=>code===primaryOf(s)?s:s.lines?.[code]
export const lineOf=(s,code=primaryOf(s))=>slot(s,code)
// 主料一律追蹤；其餘料要等全廠庫存（allot）填入 base 後才追蹤，單張獨立狀態只核主料
const tracked=(s,code)=>{
  const l=slot(s,code)
  return l&&(l===s||l.base!==undefined)?l:null
}

// 估料用的可用量與在途。有全廠庫存（base、other 由 allot 填入）就用實際數，否則用主檔的靜態數
function supply(s,code,p){
  const l=tracked(s,code)
  if(!l)return {free:p.free,incoming:p.incoming}
  const main=l===s
  return {free:r1((l.base??(main?45:0))+(l.received??0)-(l.issued??0)-(l.other??(main?15:0))),incoming:l.incoming??p.incoming}
}

export function estimate(s){
  const {panels:n,per}=s,t=bomOf(s)
  const rows=t.lines.map(([code])=>{
    const p=partOf(s,code),each=eachOf(s,code)
    const demand=demandOf(each,n,p.loss)
    const buy=suggest(demand,{...p,...supply(s,code,p)})
    return {code,name:p.name,each,demand,buy,cents:Math.round(demand*p.price*100),unit:p.unit}
  })
  const materials=rows.reduce((sum,r)=>sum+r.cents,0)
  const base=materials+n*(t.box+t.hours*hourly+t.test)*100
  const unit=Math.ceil(base/(75*n)), shipping=Math.ceil(2000/.75)
  const subtotal=unit*n+shipping, tax=Math.round(subtotal/20)
  return {rows,materials:materials/100,cost:base/100+2000,panels:n,per,type:t.code,unit,shipping,subtotal,tax,total:subtotal+tax}
}

export function customer({panels,unit,shipping,subtotal,tax,total}){
  return {panels,unit,shipping,subtotal,tax,total}
}

// 一張單對某個料的部位，預設看主料。這張單不追蹤該料時回傳 null
export function stock(s,code=primaryOf(s)){
  const l=tracked(s,code)
  if(!l)return null
  const main=l===s
  const hand=r1((l.base??(main?45:0))+l.received-l.issued), pending=r1(needOf(s,code)-l.issued)
  const available=r1(hand-(l.other??(main?15:0))), shortage=Math.max(0,r1(pending-available))
  return {hand,pending,available,shortage,reserved:s.accepted?Math.min(pending,available):0,
    buy:Math.max(0,r1(shortage-l.ordered))}
}

// 這張單有追蹤且缺料的料
export function lacks(s){
  return bomOf(s).lines.flatMap(([code])=>{
    const t=stock(s,code),p=partOf(s,code)
    return t?.shortage?[{code,name:p.name,unit:p.unit,shortage:t.shortage,buy:t.buy,ordered:slot(s,code).ordered}]:[]
  })
}

// 全廠同一料只有一個在庫數 hand。已接單者依接單先後留料，各單看到的他單留＝別張單的留料。
// 手機與桌機共用這一條規則，結果寫回各單的 base、other、incoming
export function allot(orders,code,hand){
  const users=orders.filter(s=>bomOf(s).lines.some(x=>x[0]===code)&&slot(s,code))
  const held=new Map()
  let free=hand
  for(const s of users.filter(s=>s.accepted).sort((a,b)=>a.seq-b.seq)){
    const keep=Math.max(0,Math.min(r1(needOf(s,code)-slot(s,code).issued),free))
    held.set(s,keep)
    free=r1(free-keep)
  }
  const incoming=r1(users.reduce((n,s)=>n+slot(s,code).ordered,0))
  for(const s of users){
    const l=slot(s,code)
    l.base=r1(hand-l.received+l.issued)
    l.other=r1(hand-free-(held.get(s)||0))
    l.incoming=incoming
  }
  return {hand,reserved:r1(hand-free),free}
}

function requireValid(ok,message){
  if(!ok) throw Error(message)
}

const bulk=['缺料全訂','全部到貨','整單領料']
export function transact(state,action,value,index=state.versions.length-1){
  const s=structuredClone(state)
  const q=s.versions.at(-1)
  const valid=n=>Number.isInteger(n)&&n>=1&&n<=999
  s.history.unshift(action)
  if(bulk.includes(action)){
    requireValid(s.accepted,'請先接單')
    let count=0
    for(const [code] of bomOf(s).lines){
      const l=slot(s,code),t=stock(s,code)
      if(!t)continue
      const n=action==='缺料全訂'?t.buy:action==='全部到貨'?l.ordered:Math.min(t.pending,t.reserved)
      if(!(n>0))continue
      count++
      if(action==='缺料全訂')l.ordered=r1(l.ordered+n)
      else if(action==='全部到貨'){l.received=r1(l.received+n);l.ordered=0}
      else l.issued=r1(l.issued+n)
    }
    requireValid(count,{缺料全訂:'目前沒有需要訂的缺料',全部到貨:'沒有已訂未到的料',整單領料:'本單目前沒有可領的留料'}[action])
    s.history[0]+=' × '+count+' 項'
    if(s.simulation?.trial)s.simulation.trial=false
    return s
  }
  if(['登記已訂','到貨補留','領料','退料'].includes(action)){
    requireValid(s.accepted,'請先接單')
    // value 可以是數量（主料），或 {code, qty} 指定材料表上的其他料
    const picked=value!==null&&typeof value==='object'
    const code=picked?value.code:primaryOf(s),qty=picked?value.qty:value
    const l=tracked(s,code),p=partOf(s,code)
    requireValid(l&&p,'這個料不在本單的材料表')
    // 有損耗的料以長度計，可到小數一位
    if(p.loss)requireValid(Number.isFinite(qty)&&qty>0&&qty<=9999.9&&Math.abs(qty*10-Math.round(qty*10))<1e-6,'數量請填 0.1 至 9999.9，最多一位小數')
    else requireValid(valid(qty),'數量請填 1 至 999 的整數')
    const {pending,reserved}=stock(s,code)
    s.history[0]+=(l===s?'':' '+p.name)+' × '+qty
    if(s.simulation?.trial)s.simulation.trial=false
    if(action==='登記已訂') l.ordered=r1(l.ordered+qty)
    if(action==='到貨補留'){
      requireValid(qty<=l.ordered,'超過已訂未到數量')
      l.ordered=r1(l.ordered-qty)
      l.received=r1(l.received+qty)
    }
    if(action==='領料'){
      requireValid(qty<=Math.min(pending,reserved),'超過本單留料或待領量')
      l.issued=r1(l.issued+qty)
    }
    if(action==='退料'){
      requireValid(qty<=l.issued,'超過已領數量')
      l.issued=r1(l.issued-qty)
    }
    return s
  }
  requireValid(!s.accepted,'已轉工單')
  requireValid(index===s.versions.length-1,'只能操作最新版')
  switch(action){
    case '估料':
      requireValid(!q&&valid(value),'盤數請填 1 至 999 的整數')
      s.panels=value
      break
    case '變更主料':
    case '變更端子':
      // 主料每盤用量在材料表原值與加 3 之間切換（控制盤 A 為 6 與 9）
      s.per=s.per===bomOf(s).lines[0][1]?s.per+3:bomOf(s).lines[0][1]
      s.revision++
      s.confirmed=false
      break
    case '工程確認': s.confirmed=true; break
    case '定稿鎖價':
    case '修訂定稿':
      requireValid(Boolean(q)===(action==='修訂定稿'),'請確認版本')
      requireValid(s.confirmed,'請先工程確認')
      s.versions.push({...estimate(s),revision:s.revision})
      break
    case '接單轉工單':
      requireValid(s.confirmed&&q?.revision===s.revision&&q.per===s.per&&q.panels===s.panels,'材料表已變更，請工程確認並修訂定稿')
      s.accepted=true
      break
    default: throw Error('未知操作')
  }
  return s
}

// 僅支援內建、無引號的數值樣本
export function preview(csv){
  const [fields,row]=csv.split('\n').map(line=>line.split(','))
  const data={料號:'TB-25',單位成本:8.5,安全庫存:0}
  fields.forEach((key,i)=>{
    if(['單位成本','安全庫存'].includes(key)&&row[i]?.trim()) data[key]=Number(row[i])
  })
  return Object.keys(data).join(',')+'\n'+Object.values(data).join(',')
}
