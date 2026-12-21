import {stock,transact,catalog,panelTypes,start,allot,lacks,needOf,bomOf,partOf,primaryOf,primaryInfo} from './ledger.js'
import {schedule,fresh} from './schedule.js'

export const terminal=catalog[0]
const dayMinutes=960 // 每線組裝、測試兩站各 8 小時

// rest 為真表示其餘料也已領齊，否則留在庫房待領
function seed(meta,type,panels,stage,issued=0,rest=false){
  let s=start(type,meta)
  if(!stage&&panels===s.panels)return s
  s=transact(s,'估料',panels)
  if(stage)s=transact(s,'定稿鎖價')
  if(stage>1){
    s=transact(s,'接單轉工單')
    s.seq=Number(meta.id)
    s.issued=issued
    if(issued)s.history.unshift('領料 × '+issued)
    if(rest){
      for(const code of Object.keys(s.lines))s.lines[code].issued=needOf(s,code)
      s.history.unshift('其餘料已領齊')
    }
  }
  return s
}

// 四張訂單、四種盤型，共用同一個庫房。接單先後決定留料順序
export function create(){
  const types=structuredClone(panelTypes)
  const type=code=>types.find(t=>t.code===code)
  const orders=[
    seed({id:'01',customer:'範例客戶乙',product:'輸送線控制盤',line:'C 線'},type('PNL-A'),10,0),
    seed({id:'02',customer:'範例客戶丙',product:'包裝機控制盤',line:'A 線'},type('PNL-B'),5,2,20),
    seed({id:'03',customer:'範例客戶丁',product:'空壓站控制盤',line:'B 線'},type('PNL-D'),15,2,115,true),
    seed({id:'04',customer:'範例客戶戊',product:'泵浦控制盤',line:'D 線',simulation:fresh(4)},type('PNL-C'),8,1)
  ]
  // 期初量＝架上未留量＋已接單工單的需求。端子台架上 30、變頻器只有 3，其餘料備足四張單再多留主檔的可用量
  const origin={}
  for(const p of catalog){
    const need=accepted=>orders.filter(s=>s.accepted===accepted&&uses(s,p.code)).reduce((n,s)=>n+needOf(s,p.code),0)
    const shelf=p.code==='TB-25'?30:p.code==='VFD-22'?3:p.free+need(false)
    origin[p.code]=Math.round((shelf+need(true))*10)/10
  }
  const f={types,orders,origin,importedParts:{}}
  sync(f)
  return f
}
const uses=(s,code)=>bomOf(s).lines.some(x=>x[0]===code)
const line=(s,code)=>code===primaryOf(s)?s:s.lines[code]

// 每個料全廠一個在庫數，依接單順序留料（規則在 ledger.js 的 allot）。回傳各料的 {hand, reserved, free}
export function pools(f){
  const out={}
  for(const code of Object.keys(f.origin)){
    const hand=Math.round((f.origin[code]+f.orders.reduce((n,s)=>uses(s,code)?n+line(s,code).received-line(s,code).issued:n,0))*10)/10
    out[code]=allot(f.orders,code,hand)
  }
  return out
}
// 端子台的全廠部位
export const sync=f=>pools(f)[terminal.code]

export const find=(f,id)=>f.orders.find(s=>s.id===id)

// value 是數量（主料）或 {code, qty}
export function act(f,id,action,value){
  const i=f.orders.findIndex(s=>s.id===id)
  if(i<0)throw Error('找不到工單 '+id)
  sync(f)
  const next=transact(f.orders[i],action,value)
  if(action==='接單轉工單')next.seq=1+Math.max(0,...f.orders.map(s=>s.seq||0))
  f.orders[i]=next
  sync(f)
  return next
}

// 已套用急單方案才算入，試算中不算
export function planOf(s){
  const o=s.simulation
  return schedule(s,o?.applied?o:{...o,urgent:false})
}

const short=x=>`${x.code===terminal.code?'端子':x.name} ${x.shortage} ${x.unit}`
export function overview(f){
  const all=pools(f),pool=all[terminal.code]
  const alerts=[],lines=[]
  let horizon=5
  const orders=f.orders.map(s=>{
    const t=stock(s),q=s.versions.at(-1),due=s.simulation?.due??3,lack=lacks(s)
    const plan=s.accepted?planOf(s):null
    const ok=plan&&!plan.error
    const stage=!q?'估料中':!s.accepted?'已鎖價待接單':ok?'已排程':'待料暫停'
    const late=ok?plan.late:0
    const add=(level,kind,text)=>alerts.push({level,kind,id:s.id,text})
    const buy=lack.filter(x=>x.buy).map(x=>`${x.code===terminal.code?'端子':x.name} ${x.buy}`).join('、')
    if(lack.length&&s.accepted)add('bad','缺料',`工單 ${s.id} 缺${lack.map(short).join('、')}，${
      buy?'建議訂 '+buy:'都已訂未到'}，排程暫停。`)
    else if(lack.length)add('warn','缺料',`工單 ${s.id}（${stage}）缺${lack.map(short).join('、')}，接單前建議訂 ${buy}。`)
    else if(plan?.error)add('bad','暫停',`工單 ${s.id} ${plan.error}`)
    if(late)add('bad','晚交',`工單 ${s.id} 預計 D${plan.finish} 完工，比承諾 D${due} 晚 ${late} 天。`)
    if(ok&&plan.rushLate)add('warn','急單',`工單 ${s.id} 插入的急單預計 D${plan.rushFinish}，晚 ${plan.rushLate} 天。`)
    if(q&&!s.accepted&&!lack.length)add('info','待接單',`工單 ${s.id} 已鎖價，等待接單。`)
    if(ok){
      horizon=Math.max(horizon,plan.finish,plan.rushFinish||0)
      for(const name of ['主線','備援']){
        const steps=plan.steps.filter(x=>x.line===name)
        if(steps.length)lines.push({name:name==='主線'?s.line:'備援線',id:s.id,steps})
      }
    }else lines.push({name:s.line,id:s.id,steps:[],idle:s.accepted?'待料':'未接單'})
    // shortage、buy、pending、reserved 是主料的數字，lacks 是整張材料表的缺料
    return {id:s.id,customer:s.customer,product:s.product,line:s.line,panels:s.panels,stage,due,
      primary:primaryInfo(s),type:bomOf(s).code,typeName:bomOf(s).name,items:bomOf(s).lines.length,lacks:lack,
      finish:ok?plan.finish:null,late,accepted:s.accepted,total:q?.total??null,
      pending:t.pending,reserved:t.reserved,issued:s.issued,ordered:s.ordered,shortage:t.shortage,buy:t.buy}
  })
  if(lines.filter(x=>x.name==='備援線').length>1)
    alerts.unshift({level:'bad',kind:'產線',id:null,text:'備援線被多張工單套用。各工單為獨立模擬，沒有跨單排程，請人工協調。'})
  const rank={bad:0,warn:1,info:2}
  alerts.sort((a,b)=>rank[a.level]-rank[b.level])
  for(const line of lines){
    line.days=Array.from({length:horizon},(_,i)=>{
      const minutes=line.steps.filter(x=>x.day===i+1).reduce((n,x)=>n+x.minutes,0)
      return Math.round(minutes*100/dayMinutes)
    })
    line.load=Math.round(line.days.reduce((n,x)=>n+x,0)/horizon)
    delete line.steps
  }
  return {orders,alerts,lines,horizon,pool,pools:all,
    short:orders.filter(o=>o.lacks.length).length,late:orders.filter(o=>o.late).length}
}

// 料號對應的主檔資料：內建主檔，或匯入盤型自帶的料
export function partInfo(f,code){
  return catalog.find(p=>p.code===code)??f.types.map(t=>t.parts?.[code]).find(Boolean)??f.importedParts[code]
}

// 全廠料件。每個料都追蹤在庫、留料與領退，所有工單共用
export function parts(f){
  const all=pools(f)
  return Object.keys(f.origin).map(code=>{
    const p=partInfo(f,code),users=f.orders.filter(s=>uses(s,code)).map(s=>({s,t:stock(s,code)}))
    return {code,name:p.name,unit:p.unit,...all[code],tracked:true,safety:p.safety,
      incoming:Math.round(users.reduce((n,x)=>n+line(x.s,code).ordered,0)*10)/10,
      shortage:Math.round(users.reduce((n,x)=>n+(x.s.accepted?x.t.shortage:0),0)*10)/10,
      users:users.map(x=>x.s.id),
      quoted:users.filter(x=>!x.s.accepted&&x.t.shortage).map(x=>({id:x.s.id,shortage:x.t.shortage}))}
  })
}

// 條碼或手動輸入的文字轉成工單或料號
export function resolve(f,text){
  const exact=String(text??'').normalize('NFKC').trim().toUpperCase()
  if(Object.hasOwn(f.origin,exact))return {part:partInfo(f,exact)}
  const key=exact.replace(/\s+/g,'')
  if(!key)return {error:'請輸入或掃描料號。'}
  const order=/^(?:WO|工單)-?0*(\d{1,3})$/.exec(key)
  if(order){
    const s=find(f,order[1].padStart(2,'0'))
    return s?{order:s}:{error:`查無工單 ${order[1].padStart(2,'0')}。`}
  }
  const code=Object.keys(f.origin).find(code=>code===key||code.replace(/-/g,'')===key)
  return code?{part:partInfo(f,code)}:{error:`查無料號「${key.slice(0,24)}」。請確認條碼或改用條碼表上的料號。`}
}

// 掃碼後的領料、退料。料必須在該工單的材料表上
export function move(f,id,code,action,quantity){
  const hit=resolve(f,code)
  if(hit.error)throw Error(hit.error)
  if(!hit.part)throw Error('請掃描料號條碼。')
  if(!['領料','退料'].includes(action))throw Error('未知操作')
  const s=find(f,id)
  if(!s)throw Error('請先選擇工單。')
  if(!s.accepted)throw Error(`工單 ${id} 尚未接單，不能領退料。`)
  if(!uses(s,hit.part.code))throw Error(`${hit.part.name} ${hit.part.code} 不在工單 ${id} 的材料表（${bomOf(s).name}）。`)
  return act(f,id,action,hit.part.code===primaryOf(s)?quantity:{code:hit.part.code,qty:quantity})
}

// 匯入的材料表存成盤型。代號已存在就更新該盤型：未接單的工單改用新版並須重新工程確認，已接單的沿用原版
export function saveType(f,{code,name,items,stock:shelf=[]}){
  code=String(code??'').normalize('NFKC').trim().toUpperCase()
  if(!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code))throw Error('盤型代號請用 2 至 20 個英數字或連字號，例如 PNL-X1。')
  if(!Array.isArray(items)||!items.length)throw Error('材料表沒有資料。')
  if(items.length>200)throw Error('一張材料表最多 200 項料。')
  const old=f.types.find(t=>t.code===code)
  if(!old&&f.types.length>=20)throw Error('盤型最多 20 種，請先重設。')
  const lost=items.filter(x=>x.price===undefined&&!partInfo(f,x.code))
  if(lost.length)throw Error(`存成盤型需要單價。缺單價的料：${lost.slice(0,5).map(x=>x.code).join('、')}${lost.length>5?' 等 '+lost.length+' 項':''}。`)
  const stocked=new Map(shelf.map(x=>[x.code,x]))
  const custom={}
  for(const x of items){
    const known=partInfo(f,x.code),inv=stocked.get(x.code)
    // 廠內已有的料號沿用主檔的包裝與安全量；品名、單位、損耗、單價以匯入為準，沒填才用主檔
    custom[x.code]={code:x.code,name:x.name||known?.name||x.code,unit:x.unit||known?.unit||'個',price:x.price??known.price,
      loss:x.loss??known?.loss??0,free:known?.free??0,pack:known?.pack??inv?.pack??1,incoming:0,safety:known?.safety??inv?.safety??0}
    // 庫房主檔與期初量同壽命，即使新版材料表移除該料，舊工單仍可領退。
    f.importedParts[x.code]=custom[x.code]
    // 新料號的期初在庫取匯入庫存表的「在庫－已留」，沒有庫存表就是 0。廠內已有的料號用現有庫存
    if(!(x.code in f.origin))f.origin[x.code]=inv?Math.round((inv.hand-(inv.reserved||0))*10)/10:0
  }
  const base=old??panelTypes[0]
  const type={code,name:String(name||old?.name||code).trim().slice(0,30),box:base.box,hours:base.hours,test:base.test,minutes:base.minutes,
    revision:(old?.revision||0)+1,imported:true,lines:items.map(x=>[x.code,x.each]),parts:custom}
  if(old)f.types[f.types.indexOf(old)]=type
  else f.types.push(type)
  for(const [i,s] of f.orders.entries()){
    if(s.accepted||bomOf(s).code!==code)continue
    f.orders[i]={...start(type,{id:s.id,customer:s.customer,product:s.product,line:s.line,simulation:s.simulation}),
      panels:s.panels,revision:s.revision+1,confirmed:false,versions:s.versions,
      history:[`材料表改為 ${code} 第 ${type.revision} 版，待工程確認`,...s.history]}
  }
  sync(f)
  return type
}

// 用某個盤型開一張估料單
export function addOrder(f,code,panels=1){
  const type=f.types.find(t=>t.code===code)
  if(!type)throw Error('找不到盤型 '+code)
  if(f.orders.length>=12)throw Error('最多 12 張工單，請先重設。')
  const id=String(1+Math.max(...f.orders.map(s=>Number(s.id)))).padStart(2,'0')
  let s=start(type,{id,customer:'範例客戶（新單）',product:type.name,line:'待排'})
  if(panels!==s.panels)s=transact(s,'估料',panels)
  s.history.unshift('以盤型 '+code+' 新增估料單')
  f.orders.push(s)
  sync(f)
  return s
}
