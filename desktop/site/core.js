// 桌機後台資料核心。估料、報價、留料規則與排程一律呼叫手機版引擎，本檔只負責
// 多訂單、多料號的資料組合與庫房、採購單據，不另寫第二套算法。
import {initial,estimate,stock,transact,customer,catalog,panelTypes,start,allot,suggest,needOf,bomOf,primaryOf} from '../../mobile/site/ledger.js'
import {schedule} from '../../mobile/site/schedule.js'

export const BASE_DATE='2026-12-21'
export const LINES=['主線','備援']
export const SKILLS=['組裝','測試']
const WORKERS={主線:{組裝:'甲',測試:'乙'},備援:{組裝:'丙',測試:'丁'}}
export const workerOf=(line,skill)=>WORKERS[line][skill]

// ── 日期（只算週一至週五，無國定假日） ─────────────────────────
const toDate=iso=>new Date(iso+'T00:00:00Z')
const toIso=d=>d.toISOString().slice(0,10)
const isWorkday=d=>d.getUTCDay()%6!==0
export const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(toDate(v).getTime())&&toIso(toDate(v))===v
export function addDays(iso,n){
  const d=toDate(iso)
  d.setUTCDate(d.getUTCDate()+n)
  return toIso(d)
}
export function addWorkdays(iso,n){
  const d=toDate(iso)
  while(!isWorkday(d))d.setUTCDate(d.getUTCDate()+1)
  for(let left=n;left>0;){
    d.setUTCDate(d.getUTCDate()+1)
    if(isWorkday(d))left--
  }
  return toIso(d)
}
// 以 today 為 D1 的工作日序號；早於 today 的日期回傳 0 或負數。
export function dayIndex(today,date){
  const a=toDate(addWorkdays(today,0)),b=toDate(date)
  let n=1
  if(b>=a){
    for(const d=new Date(a);d<b;){
      d.setUTCDate(d.getUTCDate()+1)
      if(isWorkday(d))n++
    }
    return n
  }
  for(const d=new Date(b);d<a;d.setUTCDate(d.getUTCDate()+1))if(isWorkday(d))n--
  return n
}
export const dateOfDay=(today,day)=>addWorkdays(today,day-1)

// ── 數量：內部一律用 0.1 單位的整數，避免浮點誤差 ───────────────
export const toQ=x=>Math.round(x*10)
export const fromQ=q=>q/10
function fail(message){throw Error(message)}
function parseQty(v,message='數量請填大於 0、最多一位小數的數字'){
  const n=typeof v==='number'?v:typeof v==='string'&&/^\d+(\.\d)?$/.test(v.trim())?Number(v):NaN
  if(!(Number.isFinite(n)&&n>0&&Math.abs(n*10-Math.round(n*10))<1e-9))fail(message)
  return toQ(n)
}

// ── 料號主檔：料號、品名、單位、單價、包裝、安全量直接讀引擎的 catalog。供應商與交期天數是採購範例資料 ──
const SUPPLY={'TB-25':['範例供應商甲',3],'TB-END':['範例供應商甲',3],'RY-24':['範例供應商乙',5],'MCB-10':['範例供應商乙',5],
  'PSU-24':['範例供應商丙',7],'DIN-35':['範例供應商丁',4],'DUCT-40':['範例供應商丁',4],'W-075':['範例供應商戊',2],
  'W-20':['範例供應商戊',2],'MK-TUBE':['範例供應商戊',2],'MC-18':['範例供應商乙',5],'OL-18':['範例供應商乙',5],
  'MCCB-100':['範例供應商己',6],'VFD-22':['範例供應商庚',10],'PLC-16':['範例供應商庚',10],'HMI-07':['範例供應商庚',10],
  'PB-22':['範例供應商辛',3],'PL-22':['範例供應商辛',3],'FAN-12':['範例供應商辛',3],'MTR-3P':['範例供應商己',6],'BUS-CU':['範例供應商丁',4]}
export function materialMaster(){
  return catalog.map(p=>{
    const [supplier,lead]=SUPPLY[p.code]||fail('料號缺採購範例資料：'+p.code)
    return {code:p.code,name:p.name,unit:p.unit,price:p.price,pack:p.pack,safety:p.safety,supplier,lead}
  })
}
// 盤型主檔：材料表、工時、箱體費都在引擎的 panelTypes，這裡只記版次與工程確認狀態
export const engineType=code=>panelTypes.find(t=>t.code===code)||fail('找不到盤型 '+code)
export const typeLines=type=>engineType(type.code).lines.map(([code,each],i)=>[code,i?each:type.per])

export const typeOf=(s,code)=>s.types.find(t=>t.code===code)
export const orderOf=(s,id)=>s.orders.find(o=>o.id===id)||fail('找不到訂單 '+id)
export const materialOf=(s,code)=>s.materials.find(m=>m.code===code)||fail('找不到料號 '+code)
export const customerOf=(s,id)=>s.customers.find(c=>c.id===id)
const quoteOf=o=>o.ledger.versions.at(-1)
const isOpen=o=>Boolean(o.acceptedAt)&&!o.completedAt

// 一張訂單的估料與報價：已定稿用鎖價版本，未定稿用引擎即時估算。
export function quoteView(s,o){
  const locked=quoteOf(o)
  const q=locked||estimate(o.ledger)
  const c=customer(q)
  const shippingCost=2000
  const process=Math.round((q.cost-q.materials-shippingCost)*100)/100
  const margin=Math.round((c.subtotal-q.cost)*100)/100
  return {locked:Boolean(locked),version:o.ledger.versions.length,revision:locked?locked.revision:o.ledger.revision,
    stale:Boolean(locked)&&(locked.revision!==o.ledger.revision||locked.per!==o.ledger.per),
    qty:o.qty,per:q.per,panelPrice:c.unit,unit:c.unit,
    shipping:c.shipping,subtotal:c.subtotal,tax:c.tax,total:c.total,
    materials:q.materials,process,shippingCost,cost:q.cost,margin,marginRate:margin/c.subtotal,
    rows:q.rows.map(r=>({code:r.code,name:r.name,unit:r.unit,each:r.each,demand:r.demand,cost:r.cents/100})),
    customer:c}
}

export function emptyState(today=BASE_DATE){
  const materials=materialMaster()
  return {today,n:{so:0,pr:0,po:0,mv:0,seq:0},customers:[],types:[],materials,
    stock:Object.fromEntries(materials.map(m=>[m.code,0])),orders:[],prs:[],pos:[],moves:[],events:[],
    plan:{applied:defaultPlanOptions(),trial:null,confirmed:null,previous:null}}
}
export const defaultPlanOptions=()=>({hours:8,absent:false,noBackup:false,rush:[],backup:[]})

// ── 庫存部位：依接單先後配料，先接先留，已留料不被後單動用 ─────────
export function onOrder(s,code){
  const requested=s.prs.filter(p=>p.code===code&&p.status==='待核').reduce((n,p)=>n+p.qty,0)
  const transit=s.pos.filter(p=>p.code===code).reduce((n,p)=>n+p.qty-p.received,0)
  return {requested,transit,total:requested+transit}
}
// 把未結工單轉成引擎的工單狀態：已領量來自庫房帳，其餘欄位由 allot 依全廠在庫填入
function working(o){
  const main=primaryOf(o.ledger)
  return {...o.ledger,id:o.id,seq:o.seq,received:0,ordered:0,issued:fromQ(o.issued[main]),
    lines:Object.fromEntries(Object.keys(o.bom).filter(code=>code!==main).map(code=>[code,{received:0,ordered:0,issued:fromQ(o.issued[code])}]))}
}
const lineOf=(w,code)=>code===primaryOf(w)?w:w.lines[code]
export function position(s){
  const open=s.orders.filter(isOpen).sort((a,b)=>a.seq-b.seq)
  const states=open.map(working)
  const byMaterial={},byOrder=Object.fromEntries(open.map((o,i)=>[o.id,{state:states[i],lines:{},shortages:[],pending:0,kitted:true}]))
  for(const m of s.materials){
    const hand=s.stock[m.code],coming=onOrder(s,m.code)
    // 留料、他單留、缺料：引擎的 allot 與 stock，手機與桌機同一條規則
    const pool=allot(states,m.code,fromQ(hand))
    let left=coming.total,pending=0,shortage=0,uncovered=0
    const lines=[]
    open.forEach((o,i)=>{
      if(!(m.code in o.bom))return
      const w=states[i]
      // 請購中與在途的量依接單先後抵各單的缺料，剩下才是未涵蓋
      lineOf(w,m.code).ordered=fromQ(left)
      const t=stock(w,m.code)
      const r={pending:toQ(t.pending),available:toQ(t.available),reserved:toQ(t.reserved),shortage:toQ(t.shortage),uncovered:toQ(t.buy)}
      lineOf(w,m.code).ordered=0
      left=Math.max(0,left-r.shortage)
      pending+=r.pending;shortage+=r.shortage;uncovered+=r.uncovered
      const line={orderId:o.id,code:m.code,demand:toQ(needOf(w,m.code)),issued:o.issued[m.code],...r}
      lines.push(line)
      const mine=byOrder[o.id]
      mine.lines[m.code]=line
      mine.pending+=r.pending
      if(r.shortage){mine.kitted=false;mine.shortages.push(line)}
    })
    const need=Math.max(0,pending+toQ(m.safety)-hand-coming.total)
    // 建議請購量：引擎的 suggest（需求＋安全量－可用－在途，再依包裝進位）
    const buy=toQ(suggest(fromQ(pending),{free:fromQ(hand),pack:m.pack,incoming:fromQ(coming.total),safety:m.safety}))
    byMaterial[m.code]={code:m.code,hand,reserved:toQ(pool.reserved),free:toQ(pool.free),pending,shortage,uncovered,
      requested:coming.requested,transit:coming.transit,need,suggest:buy,lines}
  }
  return {byMaterial,byOrder}
}
export function suggestions(s,pos=position(s)){
  return s.materials.map(m=>({...pos.byMaterial[m.code],material:m})).filter(r=>r.suggest>0)
}

// ── 排程：每張工單各呼叫一次引擎的 schedule()，缺料檢查與每盤工時由引擎依盤型決定；這裡只依產線工站的空檔順延 ──
const READY={...initial(),accepted:true,panels:1,per:1,issued:1}
export function computePlan(s,options=s.plan.applied,pos=position(s)){
  const o={...defaultPlanOptions(),...options}
  const open=s.orders.filter(isOpen)
  const rushed=x=>o.rush.includes(x.id)
  const queue=[...open].sort((a,b)=>rushed(b)-rushed(a)||a.seq-b.seq)
  const probe=schedule(READY,{urgent:true,kits:5,backup:true,noBackup:o.noBackup})
  const backupError=probe.error||null
  const cursor={主線:{組裝:0,測試:0},備援:{組裝:0,測試:0}}
  const items=[],blocked=[],steps=[]
  for(const order of queue){
    const line=o.backup.includes(order.id)?'備援':'主線'
    const mine=pos.byOrder[order.id]
    const base={orderId:order.id,line,rush:rushed(order),panels:order.qty,due:order.due,dueDay:dayIndex(s.today,order.due)}
    if(line==='備援'&&backupError){blocked.push({...base,reason:backupError});continue}
    const offset=Math.max(cursor[line].組裝,cursor[line].測試-1)
    const r=schedule(mine.state,{hours:line==='主線'?o.hours:8,
      absent:line==='主線'&&offset===0&&o.absent,due:base.dueDay-offset})
    if(r.error){
      blocked.push({...base,reason:r.error.replace('工單 '+order.id,order.id)})
      continue
    }
    const mineSteps=r.steps.map(x=>({orderId:order.id,line,skill:x.skill,worker:workerOf(line,x.skill),
      day:x.day+offset,count:x.count,minutes:x.minutes,available:x.available,rush:base.rush}))
    for(const x of mineSteps)cursor[line][x.skill]=Math.max(cursor[line][x.skill],x.day)
    steps.push(...mineSteps)
    const start=Math.min(...mineSteps.map(x=>x.day)),finish=r.finish+offset
    items.push({...base,start,finish,late:r.late,startDate:dateOfDay(s.today,start),finishDate:dateOfDay(s.today,finish)})
  }
  const horizon=Math.max(0,...items.map(x=>x.finish))
  const load=[]
  for(const line of LINES){
    if(!steps.some(x=>x.line===line))continue
    for(const skill of SKILLS)for(let day=1;day<=horizon;day++){
      const used=steps.filter(x=>x.line===line&&x.skill===skill&&x.day===day)
      const off=line==='主線'&&skill==='測試'&&o.absent&&day===2
      const available=off?0:line==='主線'&&skill==='測試'?o.hours*60:480
      load.push({line,skill,worker:workerOf(line,skill),day,date:dateOfDay(s.today,day),
        minutes:used.reduce((n,x)=>n+x.minutes,0),available,orders:used.map(x=>x.orderId)})
    }
  }
  return {options:o,items,blocked,steps,horizon,load,backupError}
}
// 主管確認後若庫存或訂單變動使完工日不同，列出差異供重新確認。
export function planDrift(s,plan=computePlan(s)){
  const c=s.plan.confirmed
  if(!c)return null
  const now=Object.fromEntries(plan.items.map(x=>[x.orderId,x.finishDate]))
  const ids=new Set([...Object.keys(now),...Object.keys(c.finishes).filter(id=>isOpen(orderOf(s,id)))])
  return [...ids].filter(id=>now[id]!==c.finishes[id]).map(id=>({orderId:id,confirmed:c.finishes[id]||null,now:now[id]||null}))
}

export function orderStatus(s,o,pos,plan){
  if(o.completedAt)return '已完工'
  if(o.acceptedAt){
    if(!pos.byOrder[o.id].kitted)return '待料'
    return plan.items.some(x=>x.orderId===o.id)?'已排程':'未排入'
  }
  return quoteOf(o)?'已報價':'估料中'
}

// ── 異動 ─────────────────────────────────────────────────────
const pad=n=>String(n).padStart(4,'0')
function move(s,type,code,delta,extra={}){
  s.stock[code]+=delta
  if(s.stock[code]<0)fail('庫存不足，無法扣帳')
  s.moves.unshift({id:'MV-'+pad(++s.n.mv),date:s.today,type,code,qty:delta,balance:s.stock[code],...extra})
}
function note(s,text){s.events.unshift({date:s.today,text})}
function syncLedger(s,o){
  const t=typeOf(s,o.typeCode)
  Object.assign(o.ledger,{per:t.per,revision:t.revision,confirmed:t.confirmed})
}
const touched=s=>{s.plan.trial=null}

const handlers={
  setToday(s,{date}){
    if(!validDate(date)||date<s.today)fail('日期不可早於目前作業日')
    s.today=date
  },
  addCustomer(s,{id,name,industry}){s.customers.push({id,name,industry})},
  addType(s,{code,note:memo=''}){
    const t=engineType(code)
    s.types.push({code,name:t.name,per:t.lines[0][1],note:memo,revision:1,confirmed:true})
  },
  openStock(s,{code,qty}){move(s,'期初',materialOf(s,code).code,parseQty(qty),{note:'期初庫存'})},

  addOrder(s,{customerId,typeCode,qty,due,rush=false,note:memo=''}){
    const type=typeOf(s,typeCode)||fail('請選擇盤型')
    if(!customerOf(s,customerId))fail('請選擇客戶')
    const n=Number(qty)
    if(!(Number.isInteger(n)&&n>=1&&n<=999))fail('數量請填 1 至 999 的整數')
    if(!validDate(due)||due<s.today)fail('交期不可早於今天')
    const ledger=transact({...start(engineType(typeCode)),per:type.per,revision:type.revision,confirmed:type.confirmed},'估料',n)
    const o={id:'SO-'+pad(++s.n.so),customerId,typeCode,qty:n,due,rush:rush===true||rush==='on'||rush==='true',
      note:String(memo).slice(0,80),createdAt:s.today,ledger,acceptedAt:null,completedAt:null,seq:null,bom:null,issued:null}
    s.orders.push(o)
    note(s,`${o.id} 建立估料：${type.name} ${n} 盤`)
    return o.id
  },
  lockQuote(s,{id}){
    const o=orderOf(s,id)
    syncLedger(s,o)
    o.ledger=transact(o.ledger,quoteOf(o)?'修訂定稿':'定稿鎖價')
    o.quotedAt=s.today
    note(s,`${o.id} 報價定稿 V${o.ledger.versions.length}`)
  },
  acceptOrder(s,{id}){
    const o=orderOf(s,id)
    syncLedger(s,o)
    if(!quoteOf(o))fail('請先定稿鎖價')
    o.ledger=transact(o.ledger,'接單轉工單')
    o.acceptedAt=s.today
    o.seq=++s.n.seq
    o.bom=Object.fromEntries(quoteOf(o).rows.map(r=>[r.code,toQ(r.demand)]))
    o.issued=Object.fromEntries(Object.keys(o.bom).map(code=>[code,0]))
    touched(s)
    note(s,`${o.id} 接單轉工單，材料表展開並留料`)
  },
  completeOrder(s,{id}){
    const o=orderOf(s,id)
    if(!isOpen(o))fail('只有已接單未完工的工單可以報完工')
    if(position(s).byOrder[o.id].pending>0)fail('尚有待領料，無法報完工')
    o.completedAt=s.today
    for(const options of [s.plan.applied,s.plan.trial,s.plan.previous?.applied])if(options)for(const list of ['rush','backup'])
      options[list]=options[list].filter(x=>x!==id)
    touched(s)
    note(s,`${o.id} 報完工`)
  },

  reviseBom(s,{code,per}){
    const t=typeOf(s,code)||fail('找不到盤型')
    const n=Number(per)
    if(!(Number.isInteger(n)&&n>=1&&n<=24))fail('每盤端子數請填 1 至 24 的整數')
    if(n===t.per)fail('每盤端子數未變更')
    Object.assign(t,{per:n,revision:t.revision+1,confirmed:false})
    for(const o of s.orders)if(o.typeCode===code&&!o.acceptedAt)syncLedger(s,o)
    note(s,`${code} 材料表改為 V${t.revision}（草稿待工程確認）`)
  },
  confirmBom(s,{code}){
    const t=typeOf(s,code)||fail('找不到盤型')
    if(t.confirmed)fail('材料表已確認')
    t.confirmed=true
    for(const o of s.orders)if(o.typeCode===code&&!o.acceptedAt)syncLedger(s,o)
    note(s,`${code} 材料表 V${t.revision} 工程確認`)
  },

  issue(s,{orderId,code,qty}){
    const o=orderOf(s,orderId),q=parseQty(qty)
    if(!isOpen(o))fail('請先接單')
    const line=position(s).byOrder[o.id].lines[materialOf(s,code).code]||fail('這個料不在本單的材料表')
    if(q>Math.min(line.pending,line.reserved))fail('超過本單留料或待領量')
    o.issued[code]+=q
    move(s,'領料',code,-q,{orderId})
    touched(s)
  },
  issueKit(s,{orderId}){
    const o=orderOf(s,orderId)
    if(!isOpen(o))fail('請先接單')
    const lines=Object.values(position(s).byOrder[o.id].lines).filter(x=>x.reserved>0)
    if(!lines.length)fail('本單目前沒有可領的留料')
    for(const x of lines){
      o.issued[x.code]+=x.reserved
      move(s,'領料',x.code,-x.reserved,{orderId,note:'整單領料'})
    }
    touched(s)
  },
  returnMaterial(s,{orderId,code,qty}){
    const o=orderOf(s,orderId),q=parseQty(qty)
    if(!isOpen(o))fail('只有未完工工單可以退料')
    materialOf(s,code)
    if(!(code in o.bom))fail('這個料不在本單的材料表')
    if(q>o.issued[code])fail('超過已領數量')
    o.issued[code]-=q
    move(s,'退料',code,q,{orderId})
    touched(s)
  },
  stocktake(s,{code,counted,note:memo=''}){
    const m=materialOf(s,code)
    const n=typeof counted==='number'?counted:/^\d+(\.\d)?$/.test(String(counted).trim())?Number(counted):NaN
    if(!(Number.isFinite(n)&&n>=0))fail('盤點數量請填 0 以上、最多一位小數的數字')
    const delta=toQ(n)-s.stock[m.code]
    move(s,delta>0?'盤盈':delta<0?'盤虧':'盤點相符',m.code,delta,{note:String(memo).slice(0,60)})
    touched(s)
  },

  requestMaterial(s,{code,qty}){
    const m=materialOf(s,code)
    const q=qty===undefined||qty===''?position(s).byMaterial[m.code].suggest:parseQty(qty)
    if(!(q>0))fail('目前沒有缺料，不需請購')
    const id='PR-'+pad(++s.n.pr)
    s.prs.unshift({id,code:m.code,qty:q,status:'待核',createdAt:s.today})
    note(s,`${id} 請購 ${m.name} ${fromQ(q)} ${m.unit}`)
    return id
  },
  requestAllShortage(s){
    const list=suggestions(s)
    if(!list.length)fail('目前沒有缺料，不需請購')
    for(const r of list)handlers.requestMaterial(s,{code:r.code})
  },
  approveRequest(s,{id}){
    const pr=s.prs.find(p=>p.id===id&&p.status==='待核')||fail('找不到待核請購單')
    const m=materialOf(s,pr.code)
    pr.status='已轉採購'
    pr.poId='PO-'+pad(++s.n.po)
    s.pos.unshift({id:pr.poId,prId:pr.id,code:pr.code,qty:pr.qty,received:0,supplier:m.supplier,
      orderedAt:s.today,eta:addWorkdays(s.today,m.lead)})
    note(s,`${pr.id} 核准轉採購 ${pr.poId}（未實際下單）`)
    return pr.poId
  },
  cancelRequest(s,{id}){
    const pr=s.prs.find(p=>p.id===id&&p.status==='待核')||fail('找不到待核請購單')
    pr.status='已取消'
    note(s,`${pr.id} 請購取消`)
  },
  receive(s,{poId,qty}){
    const po=s.pos.find(p=>p.id===poId)||fail('找不到採購單')
    const open=po.qty-po.received
    const q=qty===undefined||qty===''?open:parseQty(qty)
    if(!(q>0)||q>open)fail('超過已訂未到數量')
    po.received+=q
    if(po.received===po.qty)po.closedAt=s.today
    move(s,'入庫',po.code,q,{ref:po.id})
    touched(s)
  },

  trialPlan(s,options){
    const open=new Set(s.orders.filter(isOpen).map(o=>o.id))
    const list=v=>[...new Set(Array.isArray(v)?v:[])].filter(id=>open.has(id))
    const o={hours:Number(options.hours)===4?4:8,absent:options.absent===true,noBackup:options.noBackup===true,
      rush:list(options.rush),backup:list(options.backup)}
    const plan=computePlan(s,o)
    if(o.backup.length&&plan.backupError)fail(plan.backupError)
    s.plan.trial=o
  },
  cancelTrial(s){s.plan.trial=null},
  confirmPlan(s){
    if(!s.plan.trial)fail('請先重新試算，再由主管確認')
    s.plan.previous={applied:s.plan.applied,confirmed:s.plan.confirmed}
    s.plan.applied=s.plan.trial
    s.plan.trial=null
    const plan=computePlan(s)
    s.plan.confirmed={at:s.today,finishes:Object.fromEntries(plan.items.map(x=>[x.orderId,x.finishDate]))}
    note(s,`主管確認排程（本頁模擬，無權限認證），共 ${plan.items.length} 張工單`)
  },
  revertPlan(s){
    if(!s.plan.previous)fail('沒有可復原的前一版排程')
    Object.assign(s.plan,s.plan.previous,{previous:null,trial:null})
    note(s,'排程復原為前一版')
  }
}
export const ACTIONS=Object.keys(handlers)
// 原子交易：失敗時原狀態不變。
export function act(state,action,payload={}){
  if(!Object.hasOwn(handlers,action))fail('未知操作')
  const s=structuredClone(state)
  handlers[action](s,payload)
  return s
}
// 給範例資料連續寫入用，直接修改傳入的狀態。
export function mutate(state,action,payload={}){
  return handlers[action](state,payload)
}

// ── 報表 ─────────────────────────────────────────────────────
export function shortageReport(s,pos=position(s)){
  return s.materials.map(m=>({material:m,...pos.byMaterial[m.code],
    orders:pos.byMaterial[m.code].lines.filter(x=>x.shortage>0)}))
}
export function deliveryReport(s,plan=computePlan(s)){
  const done=s.orders.filter(o=>o.completedAt).map(o=>({orderId:o.id,customerId:o.customerId,due:o.due,
    completedAt:o.completedAt,onTime:o.completedAt<=o.due,lateDays:Math.max(0,dayIndex(o.due,o.completedAt)-1)}))
  const months=[...new Set(done.map(x=>x.completedAt.slice(0,7)))].sort().map(month=>{
    const rows=done.filter(x=>x.completedAt.startsWith(month))
    const onTime=rows.filter(x=>x.onTime).length
    return {month,total:rows.length,onTime,late:rows.length-onTime,rate:onTime/rows.length}
  })
  const onTime=done.filter(x=>x.onTime).length
  const open=plan.items.map(x=>({orderId:x.orderId,due:x.due,finishDate:x.finishDate,late:x.late}))
  return {done,months,total:done.length,onTime,rate:done.length?onTime/done.length:null,open,
    openLate:open.filter(x=>x.late>0).length,blocked:plan.blocked.length}
}
export function turnoverReport(s,days=60){
  const from=addDays(s.today,-days)
  return s.materials.map(m=>{
    const recent=s.moves.filter(x=>x.code===m.code&&x.date>from)
    const usage=-recent.filter(x=>x.type==='領料'||x.type==='退料').reduce((n,x)=>n+x.qty,0)
    const hand=s.stock[m.code],begin=hand-recent.reduce((n,x)=>n+x.qty,0),average=(begin+hand)/2
    return {material:m,usage,begin,hand,average,value:fromQ(hand)*m.price,
      turns:average>0?usage/average:null,daysOfStock:usage>0?hand/(usage/days):null}
  })
}
export function loadReport(s,plan=computePlan(s)){
  const lines=LINES.filter(line=>plan.load.some(x=>x.line===line)).map(line=>{
    const rows=plan.load.filter(x=>x.line===line)
    const minutes=rows.reduce((n,x)=>n+x.minutes,0),available=rows.reduce((n,x)=>n+x.available,0)
    return {line,minutes,available,rate:available?minutes/available:0}
  })
  const days=Array.from({length:plan.horizon},(_,i)=>{
    const day=i+1,rows=plan.load.filter(x=>x.day===day)
    return {day,date:dateOfDay(s.today,day),stations:rows,
      byLine:Object.fromEntries(LINES.map(line=>{
        const r=rows.filter(x=>x.line===line)
        const a=r.reduce((n,x)=>n+x.available,0)
        return [line,a?r.reduce((n,x)=>n+x.minutes,0)/a:null]
      }))}
  })
  return {lines,days,stations:plan.load}
}
export function overview(s){
  const pos=position(s),plan=computePlan(s,s.plan.applied,pos),delivery=deliveryReport(s,plan)
  const open=s.orders.filter(isOpen)
  return {pos,plan,delivery,
    openOrders:open.length,waiting:open.filter(o=>!pos.byOrder[o.id].kitted).length,
    quoting:s.orders.filter(o=>!o.acceptedAt).length,
    shortItems:s.materials.filter(m=>pos.byMaterial[m.code].shortage>0).length,
    openRequests:s.prs.filter(p=>p.status==='待核').length,
    openPurchases:s.pos.filter(p=>p.received<p.qty).length,
    stockValue:s.materials.reduce((n,m)=>n+fromQ(s.stock[m.code])*m.price,0),
    backlog:open.reduce((n,o)=>n+quoteView(s,o).subtotal,0)}
}
