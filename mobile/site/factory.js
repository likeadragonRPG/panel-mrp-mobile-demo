import {initial,stock,transact,catalog} from './ledger.js'
import {schedule,fresh} from './schedule.js'

export const terminal=catalog[0]
const dayMinutes=960 // 每線組裝、測試兩站各 8 小時

function seed(meta,panels,stage,issued=0){
  let s={...initial(),...meta}
  if(!stage&&panels===s.panels)return s
  s=transact(s,'估料',panels)
  if(stage)s=transact(s,'定稿鎖價')
  if(stage>1){
    s=transact(s,'接單轉工單')
    s.seq=Number(meta.id)
    s.issued=issued
    if(issued)s.history.unshift('領料 × '+issued)
  }
  return s
}

// 四張虛構訂單共用同一批端子台。接單先後決定留料順序
export function create(){
  const orders=[
    seed({id:'01',customer:'示範客戶乙',product:'輸送線控制盤',line:'C 線'},10,0),
    seed({id:'02',customer:'示範客戶丙',product:'包裝機控制盤',line:'A 線'},5,2,20),
    seed({id:'03',customer:'示範客戶丁',product:'空壓站控制盤',line:'B 線'},15,2,85),
    seed({id:'04',customer:'示範客戶戊',product:'泵浦控制盤',line:'D 線',simulation:fresh(4)},8,1)
  ]
  const f={orders,origin:45+orders.reduce((n,s)=>n+s.issued-s.received,0)}
  sync(f)
  return f
}

// 實體在庫為全廠一個數。已接單者依接單順序留料，各單看到的他單留＝別張單的留料
export function sync(f){
  const hand=f.origin+f.orders.reduce((n,s)=>n+s.received-s.issued,0)
  const held=new Map()
  let free=hand
  for(const s of f.orders.filter(s=>s.accepted).sort((a,b)=>a.seq-b.seq)){
    const keep=Math.min(s.panels*s.per-s.issued,free)
    held.set(s.id,keep)
    free-=keep
  }
  for(const s of f.orders){
    s.base=hand-s.received+s.issued
    s.other=hand-free-(held.get(s.id)||0)
  }
  return {hand,reserved:hand-free,free}
}

export const find=(f,id)=>f.orders.find(s=>s.id===id)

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

export function overview(f){
  const pool=sync(f)
  const alerts=[],lines=[]
  let horizon=5
  const orders=f.orders.map(s=>{
    const t=stock(s),q=s.versions.at(-1),due=s.simulation?.due??3
    const plan=s.accepted?planOf(s):null
    const ok=plan&&!plan.error
    const stage=!q?'估料中':!s.accepted?'已鎖價待接單':ok?'已排程':'待料暫停'
    const late=ok?plan.late:0
    const add=(level,kind,text)=>alerts.push({level,kind,id:s.id,text})
    if(t.shortage&&s.accepted)add('bad','缺料',`工單 ${s.id} 缺端子 ${t.shortage} 個，${
      t.buy?'建議訂 '+t.buy:'已訂未到 '+s.ordered}，排程暫停。`)
    else if(t.shortage)add('warn','缺料',`工單 ${s.id}（${stage}）端子缺 ${t.shortage} 個，接單前建議訂 ${t.buy}。`)
    else if(plan?.error)add('bad','暫停',`工單 ${s.id} ${plan.error}`)
    if(late)add('bad','晚交',`工單 ${s.id} 預計 D${plan.finish} 完工，比承諾 D${due} 晚 ${late} 天。`)
    if(ok&&plan.rushLate)add('warn','急單',`工單 ${s.id} 插入的急單預計 D${plan.rushFinish}，晚 ${plan.rushLate} 天。`)
    if(q&&!s.accepted&&!t.shortage)add('info','待接單',`工單 ${s.id} 已鎖價，等待接單。`)
    if(ok){
      horizon=Math.max(horizon,plan.finish,plan.rushFinish||0)
      for(const name of ['主線','備援']){
        const steps=plan.steps.filter(x=>x.line===name)
        if(steps.length)lines.push({name:name==='主線'?s.line:'備援線',id:s.id,steps})
      }
    }else lines.push({name:s.line,id:s.id,steps:[],idle:s.accepted?'待料':'未接單'})
    return {id:s.id,customer:s.customer,product:s.product,line:s.line,panels:s.panels,stage,due,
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
  return {orders,alerts,lines,horizon,pool,
    short:orders.filter(o=>o.shortage).length,late:orders.filter(o=>o.late).length}
}

// 全廠料件。只有端子台追蹤留料與領退，其餘是估料用的靜態虛構數
export function parts(f){
  const pool=sync(f)
  const live=f.orders.map(s=>({s,t:stock(s)}))
  return catalog.map((p,i)=>i?{code:p.code,name:p.name,unit:p.unit,free:p.free,incoming:p.incoming,safety:p.safety,tracked:false}:
    {code:p.code,name:p.name,unit:p.unit,hand:pool.hand,reserved:pool.reserved,free:pool.free,tracked:true,
      incoming:live.reduce((n,x)=>n+x.s.ordered,0),
      shortage:live.reduce((n,x)=>n+(x.s.accepted?x.t.shortage:0),0),
      quoted:live.filter(x=>!x.s.accepted&&x.t.shortage).map(x=>({id:x.s.id,shortage:x.t.shortage}))})
}

// 條碼或手動輸入的文字轉成工單或料號
export function resolve(f,text){
  const key=String(text??'').normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'')
  if(!key)return {error:'請輸入或掃描料號。'}
  const order=/^(?:WO|工單)-?0*(\d{1,3})$/.exec(key)
  if(order){
    const s=find(f,order[1].padStart(2,'0'))
    return s?{order:s}:{error:`查無工單 ${order[1].padStart(2,'0')}。`}
  }
  const part=catalog.find(p=>p.code===key||p.code.replace('-','')===key)
  return part?{part}:{error:`查無料號「${key.slice(0,24)}」。請確認條碼或改用條碼表上的料號。`}
}

// 掃碼後的領料、退料。只有端子台走庫房規則
export function move(f,id,code,action,quantity){
  const hit=resolve(f,code)
  if(hit.error)throw Error(hit.error)
  if(!hit.part)throw Error('請掃描料號條碼。')
  if(hit.part!==terminal)throw Error(`${hit.part.name} ${hit.part.code} 在試用版只供查詢。領退料只追蹤端子台 TB-25。`)
  if(!['領料','退料'].includes(action))throw Error('未知操作')
  const s=find(f,id)
  if(!s)throw Error('請先選擇工單。')
  if(!s.accepted)throw Error(`工單 ${id} 尚未接單，不能領退料。`)
  return act(f,id,action,quantity)
}
