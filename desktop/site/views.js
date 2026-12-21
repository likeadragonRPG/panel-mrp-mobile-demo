// 各模組畫面。全部是「狀態 → HTML 字串」的純函式，數字一律取自 core.js。
import {position,computePlan,planDrift,orderStatus,quoteView,suggestions,shortageReport,deliveryReport,
  turnoverReport,loadReport,overview,typeOf,customerOf,materialOf,engineType,dateOfDay,fromQ,LINES,SKILLS,workerOf} from './core.js'
import {brand,estimate,start} from '../../mobile/site/ledger.js'
import {esc,money,qty,md,mdw,pct,badge,statusBadge,button,table,tiles,card,tabs,attrs} from './ui.js'
import {columns,rows as barRows,shares,gantt,COLOR} from './charts.js'

export const NAV=[['','總覽'],['orders','訂單管理'],['bom','BOM 管理'],['warehouse','庫房'],['purchase','採購'],
  ['schedule','排程甘特圖'],['quote','報價'],['reports','報表']]
export const DISCLAIMER='排程採規則試算，未使用 AI'

export function parseRoute(hash=''){
  const [path,query='']=String(hash).replace(/^#\/?/,'').split('?')
  return {page:NAV.some(([p])=>p===path)?path:'',q:Object.fromEntries(new URLSearchParams(query))}
}
const href=(page,q={})=>{
  const query=new URLSearchParams(Object.entries(q).filter(([,v])=>v!==undefined&&v!=='')).toString()
  return '#/'+page+(query?'?'+query:'')
}
const link=(page,q,text)=>`<a href="${href(page,q)}">${text}</a>`
const hidden=o=>Object.entries(o).map(([k,v])=>`<input type="hidden" name="${k}" value="${esc(v)}">`).join('')
const qtyForm=(action,data,label,value='',{alt=false,disabled=false}={})=>
  `<form class="inline" data-act="${action}">${hidden(data)}<input name="qty" inputmode="decimal" value="${esc(value)}" aria-label="${label}數量" ${disabled?'disabled':''}>
  <button class="${alt?'alt':''}" ${disabled?'disabled':''}>${label}</button></form>`

function context(s,q){
  const pos=position(s),plan=computePlan(s,s.plan.applied,pos)
  const list=s.orders.map(o=>{
    const status=orderStatus(s,o,pos,plan)
    return {o,status,customer:customerOf(s,o.customerId),type:typeOf(s,o.typeCode),quote:quoteView(s,o),
      item:plan.items.find(x=>x.orderId===o.id),blocked:plan.blocked.find(x=>x.orderId===o.id),mine:pos.byOrder[o.id]}
  })
  return {s,q,pos,plan,list,find:id=>list.find(x=>x.o.id===id)}
}
const orderLink=id=>link('orders',{id},esc(id))
const finishCell=r=>r.o.completedAt?md(r.o.completedAt)+(r.o.completedAt>r.o.due?' '+badge('晚交','bad'):''):
  r.item?md(r.item.finishDate)+(r.item.late?' '+badge('晚 '+r.item.late+' 天','bad'):''):r.blocked?'<span class="muted">缺料未排</span>':'—'

// ── 總覽 ─────────────────────────────────────────────────────
function dashboard(c){
  const {s,plan}=c,o=overview(s),drift=planDrift(s,plan)||[]
  const sug=suggestions(s,c.pos)
  const alerts=[]
  for(const x of plan.items.filter(x=>x.late>0))alerts.push(['bad',`${orderLink(x.orderId)} 預計 ${md(x.finishDate)} 完工，晚交 ${x.late} 天`,link('schedule',{},'去排程')])
  if(drift.length)alerts.push(['warn',`排程與主管確認版不同，共 ${drift.length} 張工單`,link('schedule',{},'重新確認')])
  if(sug.length)alerts.push(['bad',`${sug.length} 項料號有缺料尚未請購`,link('purchase',{},'轉請購')])
  const waiting=s.prs.filter(p=>p.status==='待核').length
  if(waiting)alerts.push(['warn',`${waiting} 張請購單待核`,link('purchase',{},'去核准')])
  const overdue=s.pos.filter(p=>p.received<p.qty&&p.eta<s.today).length
  if(overdue)alerts.push(['warn',`${overdue} 張採購單已過預計到貨日`,link('purchase',{},'查看在途')])
  for(const t of s.types.filter(t=>!t.confirmed))alerts.push(['warn',`${esc(t.code)} 材料表 V${t.revision} 待工程確認`,link('bom',{type:t.code},'去確認')])
  for(const r of c.list.filter(r=>r.status==='已報價'&&r.quote.stale))alerts.push(['warn',`${orderLink(r.o.id)} 報價後材料表已變更，需修訂定稿`,link('quote',{id:r.o.id},'去修訂')])
  const d=o.delivery,load=loadReport(s,plan),short=shortageReport(s,c.pos)
  return tiles([
    ['未結工單',o.openOrders,`其中待料 ${o.waiting} 張`,o.waiting?'warn':''],
    ['報價與估料中',o.quoting,'尚未接單'],
    ['缺料料號',o.shortItems,`共 ${s.materials.length} 項料號`,o.shortItems?'bad':''],
    ['待核請購',o.openRequests,`在途採購 ${o.openPurchases} 張`],
    ['歷史準時率',pct(d.rate),`${d.onTime}／${d.total} 張準時`],
    ['未結訂單金額',money(o.backlog),'NT$ 未稅，依鎖價版本'],
    ['庫存金額',money(o.stockValue),'NT$ 在庫量 × 單位成本']
  ])+`<div class="grid2">
  ${card('需要處理',alerts.length?`<ul class="alerts">${alerts.map(([tone,text,action])=>
    `<li class="${tone}"><span>${text}</span>${action}</li>`).join('')}</ul>`:'<p class="muted">目前沒有待處理事項。</p>',{note:'規則檢查，非 AI 判斷'})}
  ${card('最近動態',`<ul class="feed">${s.events.slice(0,8).map(e=>`<li><time>${md(e.date)}</time>${esc(e.text)}</li>`).join('')}</ul>`)}
  ${card('產線負荷',loadChart(load),{note:'已排工時 ÷ 可用工時'})}
  ${card('每月交期達成',deliveryChart(d),{note:'完工工單張數'})}
  ${card('缺料涵蓋',shortageChart(short)+`<p class="muted">各料號未結需求的來源占比。詳見 ${link('reports',{tab:'shortage'},'缺料報表')}。</p>`)}
  ${card('未結工單',table([['工單',r=>orderLink(r.o.id)+(r.o.rush?' '+badge('急','warn'):'')],['客戶',r=>esc(r.customer.name)],
    ['交期',r=>md(r.o.due)],['狀態',r=>statusBadge(r.status)],['預計完工',r=>finishCell(r)]],c.list.filter(r=>r.mine)),
    {note:'依接單先後'})}
  </div>`
}
const loadChart=load=>load.days.length?columns({label:'產線每日負荷',categories:load.days.map(d=>md(d.date)),unit:'%',max:100,
  series:load.lines.map((l,i)=>({name:l.line,color:i?COLOR.aqua:COLOR.blue,values:load.days.map(d=>d.byLine[l.line]==null?null:Math.round(d.byLine[l.line]*100))}))})
  :'<p class="muted">目前沒有已排入的工單。</p>'
const deliveryChart=d=>d.months.length?columns({label:'每月準時與晚交張數',categories:d.months.map(m=>m.month.slice(5)+' 月'),stacked:true,unit:' 張',
  topLabel:i=>'準時 '+pct(d.months[i].rate),series:[{name:'準時',color:COLOR.blue,values:d.months.map(m=>m.onTime)},
    {name:'晚交',color:COLOR.orange,values:d.months.map(m=>m.late)}]}):'<p class="muted">尚無完工紀錄。</p>'
const shortageChart=report=>shares({label:'各料號未結需求涵蓋占比',
  series:[{name:'現貨已留',color:COLOR.blue},{name:'請購中或在途',color:COLOR.aqua},{name:'尚未請購',color:COLOR.orange}],
  items:report.map(r=>{
    const covered=Math.min(r.shortage,r.requested+r.transit)
    return {label:r.material.name,parts:[r.reserved,covered,r.shortage-covered],
      note:r.shortage?`缺 ${qty(r.shortage)} ${r.material.unit}`:'齊料'}
  })})

// ── 訂單管理 ─────────────────────────────────────────────────
const STATUSES=['估料中','已報價','待料','已排程','未排入','已完工']
function bomTable(c,r){
  const {s}=c
  return table([
    ['料號',x=>esc(x.code)],['品名',x=>esc(x.name)],['每盤用量',x=>x.each+' '+esc(x.unit),'num'],
    ['需求（含損耗）',x=>x.demand+' '+esc(x.unit),'num'],
    ...(r.mine?[['已領',x=>qty(r.mine.lines[x.code].issued),'num'],['本單留料',x=>qty(r.mine.lines[x.code].reserved),'num'],
      ['缺料',x=>r.mine.lines[x.code].shortage?`<b class="bad">${qty(r.mine.lines[x.code].shortage)}</b>`:'0','num']]:
      r.o.completedAt?[['已領',x=>qty(r.o.issued[x.code]),'num']]:[['目前在庫',x=>qty(s.stock[x.code]),'num']]),
    ['材料成本',x=>money(x.cost),'num']
  ],r.quote.rows)
}
function orderDetail(c,r){
  const {o,quote:q,type}=r
  const act=[]
  if(r.status==='估料中')act.push(button('定稿鎖價','lockQuote',{id:o.id},{disabled:!type.confirmed}))
  if(r.status==='已報價'){
    if(q.stale)act.push(button('修訂定稿','lockQuote',{id:o.id},{disabled:!type.confirmed}))
    act.push(button('接單轉工單','acceptOrder',{id:o.id},{disabled:q.stale}))
  }
  if(r.mine){
    act.push(button('整單領料','issueKit',{orderId:o.id},{alt:true,disabled:!Object.values(r.mine.lines).some(x=>x.reserved>0)}))
    act.push(button('報完工','completeOrder',{id:o.id},{disabled:r.mine.pending>0,confirm:`${o.id} 報完工後不可退料，確定？`}))
  }
  const hint=!type.confirmed&&!o.acceptedAt?`材料表 V${type.revision} 為草稿，請先到 ${link('bom',{type:type.code},'BOM 管理')} 工程確認。`:
    q.stale?'報價後材料表已變更，請修訂定稿後再接單。':r.blocked?esc(r.blocked.reason):
    r.mine&&r.mine.pending>0?'尚有待領料，領齊後才能報完工。':''
  return card(`${esc(o.id)}　${esc(r.customer.name)}`,`
    <dl class="facts">
      <div><dt>盤型</dt><dd>${esc(type.name)}（${esc(type.code)}）</dd></div>
      <div><dt>數量</dt><dd>${o.qty} 盤</dd></div>
      <div><dt>交期</dt><dd>${mdw(o.due)}${o.rush?' '+badge('客戶急件','warn'):''}</dd></div>
      <div><dt>狀態</dt><dd>${statusBadge(r.status)}</dd></div>
      <div><dt>預計完工</dt><dd>${finishCell(r)}</dd></div>
      <div><dt>報價</dt><dd>${q.locked?'V'+q.version+' 已鎖價':'未定稿試算'}　含稅 NT$ ${money(q.total)}</dd></div>
    </dl>
    ${o.note?`<p class="muted">備註：${esc(o.note)}</p>`:''}
    ${hint?`<p class="hint">${hint}</p>`:''}
    <div class="actions">${act.join('')}${link('quote',{id:o.id},'看報價')}${r.mine?link('warehouse',{tab:'issue',order:o.id},'到庫房領料')+link('schedule',{},'看排程'):''}</div>
    <h3>材料表展開（${esc(type.name)} V${q.revision}，共 ${q.rows.length} 項，每盤端子 ${q.per} 個）</h3>${bomTable(c,r)}`,{cls:'detail'})
}
function orders(c){
  const {s,q}=c
  const shown=c.list.filter(r=>!q.status||r.status===q.status).reverse()
  const sel=q.id&&c.find(q.id)
  const count=st=>c.list.filter(r=>r.status===st).length
  return `<nav class="chips">${link('orders',{},'全部 '+c.list.length)}${STATUSES.filter(count).map(st=>
    `<a href="${href('orders',{status:st})}" ${q.status===st?'aria-current="page"':''}>${st} ${count(st)}</a>`).join('')}</nav>
  <details class="card form" ${q.new?'open':''}><summary>新增訂單（請勿填真實資料）</summary>
    <form data-act="addOrder" class="fields">
      <label>客戶<select name="customerId">${s.customers.map(x=>`<option value="${x.id}">${esc(x.name)}｜${esc(x.industry)}</option>`).join('')}</select></label>
      <label>盤型<select name="typeCode">${s.types.map(t=>`<option value="${t.code}">${esc(t.code)} ${esc(t.name)}</option>`).join('')}</select></label>
      <label>盤數<input name="qty" inputmode="numeric" value="5"></label>
      <label>交期<input name="due" type="date" value="${dateOfDay(s.today,15)}" min="${s.today}"></label>
      <label class="check"><input type="checkbox" name="rush">客戶急件</label>
      <label class="wide">備註<input name="note" maxlength="80" placeholder="請勿填真實資料"></label>
      <button>建立並估料</button>
    </form></details>
  ${sel?orderDetail(c,sel):''}
  ${card('訂單列表',table([
    ['單號',r=>orderLink(r.o.id)+(r.o.rush?' '+badge('急','warn'):'')],['客戶',r=>esc(r.customer.name)],
    ['盤型',r=>esc(r.type.name)],['盤數',r=>r.o.qty,'num'],['建立',r=>md(r.o.createdAt)],['交期',r=>md(r.o.due)],
    ['狀態',r=>statusBadge(r.status)],['預計／實際完工',r=>finishCell(r)],['含稅報價',r=>money(r.quote.total),'num']
  ],shown,{rowAttr:r=>r.o.id===q.id?'class="selected"':''}),{note:`共 ${shown.length} 張，僅存本分頁`})}`
}

// ── BOM 管理 ─────────────────────────────────────────────────
function bom(c){
  const {s,q}=c
  const t=typeOf(s,q.type)||s.types[0]
  const perPanel=x=>estimate({...start(engineType(x.code)),per:x.per,panels:1})
  const e=perPanel(t),et=engineType(t.code)
  const using=c.list.filter(r=>r.o.typeCode===t.code&&!r.o.completedAt)
  const mat=code=>s.materials.find(m=>m.code===code)
  // 這張材料表的料，還有哪些盤型也用
  const shared=code=>s.types.filter(x=>x.code!==t.code&&engineType(x.code).lines.some(l=>l[0]===code)).map(x=>x.code.replace('PNL-',''))
  return card('盤型與材料表',table([
    ['盤型代號',x=>link('bom',{type:x.code},esc(x.code))],['名稱',x=>esc(x.name)],['料件項數',x=>engineType(x.code).lines.length,'num'],
    ['每盤端子數',x=>x.per,'num'],['每盤材料成本',x=>money(perPanel(x).materials),'num'],['每盤每站分鐘',x=>engineType(x.code).minutes,'num opt'],
    ['版次',x=>'V'+x.revision,'num'],
    ['狀態',x=>x.confirmed?badge('工程已確認','ok'):badge('草稿待確認','warn')],
    ['未結訂單',x=>c.list.filter(r=>r.o.typeCode===x.code&&!r.o.completedAt).length,'num'],['說明',x=>esc(x.note),'opt']
  ],s.types,{rowAttr:x=>x.code===t.code?'class="selected"':''}),
  {note:'每種盤型各有一張獨立材料表、工時與箱體費，與手機版共用同一份引擎資料'})+
  card(`${esc(t.code)} ${esc(t.name)}　材料表 V${t.revision}`,`
    <p>${t.confirmed?badge('工程已確認','ok'):badge('草稿待確認','warn')}　共 ${e.rows.length} 項料，每盤材料成本 NT$ ${money(e.materials)}。
    組配 ${et.hours} 小時、箱體 NT$ ${money(et.box)}、測試 NT$ ${money(et.test)}，每盤每站 ${et.minutes} 分鐘（皆為範例）。</p>
    <div class="actions">
      <form class="inline" data-act="reviseBom">${hidden({code:t.code})}<label>每盤端子數
        <input name="per" inputmode="numeric" value="${t.per}" aria-label="每盤端子數"></label><button class="alt">變更並升版</button></form>
      ${button('工程確認','confirmBom',{code:t.code},{disabled:t.confirmed})}
    </div>
    <p class="muted">後台只開放調整端子台用量；其餘料件請在手機版匯入 BOM 存成盤型。變更後版次加一並轉為草稿；未接單的訂單須工程確認並修訂定稿才能接單，已接單工單沿用當時鎖定的版本。</p>
    ${table([['料號',x=>esc(x.code)],['品名',x=>esc(x.name)],['每盤用量',x=>x.each+' '+esc(x.unit),'num'],
      ['每盤需求（含損耗）',x=>x.demand+' '+esc(x.unit),'num'],['單位成本',x=>mat(x.code).price,'num'],
      ['每盤材料成本',x=>money(x.cents/100),'num'],['供應商',x=>esc(mat(x.code).supplier)],
      ['共用盤型',x=>shared(x.code).length?shared(x.code).join('、'):'<span class="muted">本盤型專用</span>']],e.rows)}
    <h3>使用此盤型的未結訂單</h3>
    ${table([['單號',r=>orderLink(r.o.id)],['客戶',r=>esc(r.customer.name)],['盤數',r=>r.o.qty,'num'],['狀態',r=>statusBadge(r.status)],
      ['鎖定版次',r=>r.quote.locked?'V'+r.quote.revision:'—'],
      ['備註',r=>r.o.acceptedAt?'已接單，沿用鎖定版本':r.quote.stale?badge('需修訂定稿','warn'):!t.confirmed?badge('等工程確認','warn'):'']],
      using,{empty:'沒有未結訂單使用此盤型'})}`)
}

// ── 庫房 ─────────────────────────────────────────────────────
const WAREHOUSE_TABS=[['stock','庫存總覽'],['receive','入庫'],['issue','領料與退料'],['count','盤點'],['moves','異動紀錄']]
function warehouse(c){
  const {s,q,pos}=c,tab=WAREHOUSE_TABS.some(([k])=>k===q.tab)?q.tab:'stock'
  const head=tabs('#/warehouse?tab=',WAREHOUSE_TABS,tab)
  if(tab==='receive'){
    const open=s.pos.filter(p=>p.received<p.qty)
    return head+card('採購到貨入庫',table([
      ['採購單',p=>esc(p.id)],['料號',p=>esc(p.code)],['品名',p=>esc(materialOf(s,p.code).name)],['供應商',p=>esc(p.supplier),'opt'],
      ['訂購',p=>qty(p.qty),'num opt'],['已到',p=>qty(p.received),'num'],['未到',p=>qty(p.qty-p.received),'num'],
      ['預計到貨',p=>md(p.eta)+(p.eta<s.today?' '+badge('已逾期','warn'):'')],
      ['入庫數量',p=>qtyForm('receive',{poId:p.id},'入庫',fromQ(p.qty-p.received))]
    ],open,{empty:'沒有在途採購單。請先到採購模組把缺料轉請購並核准。'}),{note:'入庫後依接單先後自動補留料'})
  }
  if(tab==='issue'){
    const open=c.list.filter(r=>r.mine)
    const r=open.find(x=>x.o.id===q.order)||open[0]
    if(!r)return head+card('領料與退料','<p class="muted">沒有未結工單。</p>')
    return head+`<nav class="chips">${open.map(x=>`<a href="${href('warehouse',{tab:'issue',order:x.o.id})}" ${x===r?'aria-current="page"':''}>${esc(x.o.id)} ${x.mine.kitted?'':'· 缺料'}</a>`).join('')}</nav>`+
    card(`${esc(r.o.id)}　${esc(r.customer.name)}｜${esc(r.type.name)} ${r.o.qty} 盤`,`
      <div class="actions">${button('整單領料','issueKit',{orderId:r.o.id},{disabled:!Object.values(r.mine.lines).some(x=>x.reserved>0)})}
      <span class="muted">一次領出本單全部已留料。超過留料或待領量會被擋下。</span></div>
      ${table([['料號',x=>esc(x.code)],['品名',x=>esc(materialOf(s,x.code).name)],['單位',x=>esc(materialOf(s,x.code).unit),'opt'],
        ['需求',x=>qty(x.demand),'num opt'],['已領',x=>qty(x.issued),'num'],['待領',x=>qty(x.pending),'num'],
        ['本單留料',x=>qty(x.reserved),'num'],['缺料',x=>x.shortage?`<b class="bad">${qty(x.shortage)}</b>`:'0','num'],
        ['領料',x=>qtyForm('issue',{orderId:r.o.id,code:x.code},'領料',x.reserved?fromQ(x.reserved):'',{disabled:!x.reserved})],
        ['退料',x=>qtyForm('returnMaterial',{orderId:r.o.id,code:x.code},'退料','',{alt:true,disabled:!x.issued})]
      ],Object.values(r.mine.lines))}`)
  }
  if(tab==='count')return head+card('盤點過帳',table([
    ['料號',m=>esc(m.code)],['品名',m=>esc(m.name)],['單位',m=>esc(m.unit),'opt'],['帳上在庫',m=>qty(s.stock[m.code]),'num'],
    ['已留料',m=>qty(pos.byMaterial[m.code].reserved),'num'],
    ['實盤數量與說明',m=>`<form class="inline" data-act="stocktake">${hidden({code:m.code})}
      <input name="counted" inputmode="decimal" value="${fromQ(s.stock[m.code])}" aria-label="${esc(m.name)}實盤數量">
      <input name="note" class="wide" maxlength="60" placeholder="差異說明" aria-label="差異說明"><button class="alt">過帳</button></form>`]
  ],s.materials),{note:'實盤少於已留料時，後接的工單會轉為缺料並影響排程'})
  if(tab==='moves'){
    const types=['入庫','領料','退料','盤盈','盤虧','盤點相符','期初']
    const list=s.moves.filter(x=>!q.type||x.type===q.type)
    return head+`<nav class="chips">${link('warehouse',{tab:'moves'},'全部')}${types.map(t=>
      `<a href="${href('warehouse',{tab:'moves',type:t})}" ${q.type===t?'aria-current="page"':''}>${t}</a>`).join('')}</nav>`+
    card('異動紀錄',table([['編號',x=>esc(x.id)],['日期',x=>md(x.date)],['類別',x=>badge(x.type,x.qty<0?'info':x.qty>0?'ok':'')],
      ['料號',x=>esc(x.code)],['品名',x=>esc(materialOf(s,x.code).name)],['異動量',x=>(x.qty>0?'+':'')+qty(x.qty),'num'],
      ['結存',x=>qty(x.balance),'num'],['對應單據',x=>x.orderId?orderLink(x.orderId):esc(x.ref||'')],['說明',x=>esc(x.note||'')]
    ],list.slice(0,60)),{note:`共 ${list.length} 筆，顯示最近 ${Math.min(60,list.length)} 筆`})
  }
  const value=s.materials.reduce((n,m)=>n+fromQ(s.stock[m.code])*m.price,0)
  return head+card('庫存總覽',table([
    ['料號',m=>esc(m.code)],['品名',m=>esc(m.name)],['單位',m=>esc(m.unit)],
    ['在庫',m=>qty(pos.byMaterial[m.code].hand),'num'],['已留料',m=>qty(pos.byMaterial[m.code].reserved),'num'],
    ['可用',m=>qty(pos.byMaterial[m.code].free),'num'],['未結待領',m=>qty(pos.byMaterial[m.code].pending),'num'],
    ['缺料',m=>pos.byMaterial[m.code].shortage?`<b class="bad">${qty(pos.byMaterial[m.code].shortage)}</b>`:'0','num'],
    ['請購中',m=>qty(pos.byMaterial[m.code].requested),'num'],['在途',m=>qty(pos.byMaterial[m.code].transit),'num'],
    ['安全量',m=>m.safety,'num'],['庫存金額',m=>money(fromQ(s.stock[m.code])*m.price),'num']
  ],s.materials),{note:`庫存金額合計 NT$ ${money(value)}｜在庫＝已留料＋可用；在途與請購中不算現貨`})
}

// ── 採購 ─────────────────────────────────────────────────────
function purchase(c){
  const {s,pos}=c,sug=suggestions(s,pos)
  const waiting=s.prs.filter(p=>p.status==='待核'),transit=s.pos.filter(p=>p.received<p.qty)
  const closed=s.pos.filter(p=>p.received>=p.qty)
  const mat=p=>materialOf(s,p.code)
  return tiles([['待請購料號',sug.length,'缺料且尚未請購',sug.length?'bad':''],['待核請購單',waiting.length,'核准後轉為在途採購'],
    ['在途採購單',transit.length,'到貨後入庫補留料'],['已結採購單',closed.length,'作業期間累計']])+
  card('缺料轉請購',`<div class="actions">${button('全部轉請購','requestAllShortage',{},{disabled:!sug.length})}
    <span class="muted">建議量＝未結待領＋安全量－在庫－請購中－在途，再依最小包裝進位（與手機版估料同一條規則）。</span></div>
    ${table([['料號',r=>esc(r.code)],['品名',r=>esc(r.material.name)],['未結待領',r=>qty(r.pending),'num'],['在庫',r=>qty(r.hand),'num'],
      ['請購中',r=>qty(r.requested),'num'],['在途',r=>qty(r.transit),'num'],['淨缺',r=>`<b class="bad">${qty(r.need)}</b>`,'num'],
      ['最小包裝',r=>r.material.pack+' '+esc(r.material.unit),'num opt'],['供應商',r=>esc(r.material.supplier),'opt'],
      ['請購數量',r=>qtyForm('requestMaterial',{code:r.code},'轉請購',fromQ(r.suggest))]
    ],sug,{empty:'目前沒有需要請購的缺料。'})}`)+
  card('請購單（待核）',table([['請購單',p=>esc(p.id)],['日期',p=>md(p.createdAt)],['料號',p=>esc(p.code)],['品名',p=>esc(mat(p).name)],
    ['數量',p=>qty(p.qty)+' '+esc(mat(p).unit),'num'],['供應商',p=>esc(mat(p).supplier)],['交期',p=>mat(p).lead+' 個工作日','num'],
    ['處理',p=>button('核准轉採購','approveRequest',{id:p.id})+button('取消','cancelRequest',{id:p.id},{alt:true})]
  ],waiting,{empty:'沒有待核請購單。'}),{note:'本頁模擬，不會真的下單或寄送'})+
  card('在途採購',table([['採購單',p=>esc(p.id)],['來源請購',p=>esc(p.prId),'opt'],['料號',p=>esc(p.code)],['品名',p=>esc(mat(p).name)],
    ['供應商',p=>esc(p.supplier),'opt'],['訂購',p=>qty(p.qty),'num opt'],['已到',p=>qty(p.received),'num'],['未到',p=>qty(p.qty-p.received),'num'],
    ['下單日',p=>md(p.orderedAt),'opt'],['預計到貨',p=>md(p.eta)+(p.eta<s.today?' '+badge('已逾期','warn'):'')],
    ['到貨',p=>qtyForm('receive',{poId:p.id},'到貨入庫',fromQ(p.qty-p.received))]
  ],transit,{empty:'沒有在途採購單。'}))+
  card('最近結案的採購單',table([['採購單',p=>esc(p.id)],['料號',p=>esc(p.code)],['品名',p=>esc(mat(p).name)],
    ['數量',p=>qty(p.qty)+' '+esc(mat(p).unit),'num'],['下單日',p=>md(p.orderedAt)],['結案日',p=>md(p.closedAt)]],closed.slice(0,8)),
    {note:`共 ${closed.length} 張，顯示最近 8 張`})
}

// ── 排程甘特圖 ───────────────────────────────────────────────
function ganttOf(c,plan){
  const {s}=c
  const days=Array.from({length:plan.horizon},(_,i)=>({day:i+1,label:md(dateOfDay(s.today,i+1))}))
  return gantt({days,items:plan.items.map(x=>{
    const r=c.find(x.orderId)
    return {...x,caption:`${r.customer.name}｜${x.line}`,inside:`${x.panels} 盤`,dueLabel:md(x.due),
      title:`${x.orderId} ${r.type.name} ${r.o.qty} 盤｜${x.line} D${x.start}–D${x.finish}｜交期 ${md(x.due)}`}
  })})
}
function stationGrid(c,plan){
  const days=Array.from({length:plan.horizon},(_,i)=>i+1)
  const lines=LINES.filter(line=>plan.steps.some(x=>x.line===line))
  const body=lines.flatMap(line=>SKILLS.map(skill=>`<tr><th>${line}・${skill}<small>專員${workerOf(line,skill)}</small></th>${days.map(day=>{
    const x=plan.steps.find(x=>x.line===line&&x.skill===skill&&x.day===day)
    const off=plan.load.find(l=>l.line===line&&l.skill===skill&&l.day===day)?.available===0
    return x?`<td class="${x.rush?'hot':'lot'}" title="${x.minutes}／${x.available} 分鐘">${esc(x.orderId)}<small>${x.count} 盤・${Math.round(x.minutes/x.available*100)}%</small></td>`
      :`<td class="idle">${off?'缺班':'·'}</td>`
  }).join('')}</tr>`))
  return `<div class="tablewrap"><table class="stations"><thead><tr><th>工站與人員</th>${days.map(d=>`<th>D${d}<small>${md(dateOfDay(c.s.today,d))}</small></th>`).join('')}</tr></thead>
    <tbody>${body.join('')||'<tr><td class="empty">沒有已排入的工單</td></tr>'}</tbody></table></div>`
}
function schedule(c){
  const {s,pos}=c,base=c.plan,trial=s.plan.trial&&computePlan(s,s.plan.trial,pos)
  const shown=trial||base,o=shown.options,drift=planDrift(s,base)||[]
  const open=c.list.filter(r=>r.mine)
  const baseOf=id=>base.items.find(x=>x.orderId===id)
  const state=trial?badge('試算中・尚未套用','warn'):s.plan.confirmed?drift.length?badge('已變動・待主管重新確認','warn'):badge(`主管已確認 ${md(s.plan.confirmed.at)}`,'ok'):badge('未確認','')
  const compare=trial?card('試算與現行排程比較',table([
    ['工單',x=>orderLink(x.orderId)+(x.rush?' '+badge('急單優先','warn'):'')],['產線',x=>x.line],['交期',x=>md(x.due)],
    ['現行完工',x=>baseOf(x.orderId)?md(baseOf(x.orderId).finishDate):'未排入'],['試算完工',x=>md(x.finishDate)],
    ['差異',x=>{const b=baseOf(x.orderId);if(!b)return '新排入';const d=x.finish-b.finish;return d?`${d>0?'延後':'提前'} ${Math.abs(d)} 個工作日`:'不變'}],
    ['結果',x=>x.late?badge('晚 '+x.late+' 天','bad'):badge('準時','ok')]
  ],trial.items)+`<div class="actions">${button('主管確認套用','confirmPlan',{},{confirm:`套用試算排程：${trial.items.length} 張工單，晚交 ${trial.items.filter(x=>x.late).length} 張。確認？`})}
    ${button('取消試算','cancelTrial',{},{alt:true})}<span class="muted">主管確認為本頁模擬，沒有登入與權限認證。</span></div>`,{cls:'trial'}):''
  return `<div class="statusbar">${state}
    <span>已排入 ${shown.items.length} 張・缺料未排 ${shown.blocked.length} 張・晚交 ${shown.items.filter(x=>x.late).length} 張</span>
    ${!trial&&s.plan.previous?button('復原前一版','revertPlan',{},{alt:true}):''}</div>
  ${drift.length&&!trial?`<p class="hint">庫存或訂單異動後，以下工單完工日與確認版不同：${drift.map(d=>`${esc(d.orderId)}（${d.confirmed?md(d.confirmed):'未排'} → ${d.now?md(d.now):'未排'}）`).join('、')}。請重新試算並確認。</p>`:''}
  ${card(trial?'試算排程甘特圖':'現行排程甘特圖',shown.items.length?ganttOf(c,shown):'<p class="muted">沒有齊料可排的工單。</p>',{note:'D1＝作業日；只排週一至週五，無國定假日'})}
  ${compare}
  ${card('產線與人員',stationGrid(c,shown),{note:'每線組裝、測試各一名專員一站；每盤每站分鐘數依盤型（96 至 144 分鐘），每站每日一批、每批至多 5 盤'})}
  <div class="grid2">
  ${card('急單插入與產線設定',`<form data-act="trialPlan">
    ${table([['工單',r=>esc(r.o.id)+(r.o.rush?' '+badge('客戶急件','warn'):'')],['盤型',r=>esc(r.type.name)],['盤數',r=>r.o.qty,'num'],['交期',r=>md(r.o.due)],
      ['急單優先',r=>`<input type="checkbox" name="rush" value="${r.o.id}" aria-label="${r.o.id} 急單優先" ${attrs({checked:o.rush.includes(r.o.id)})}>`],
      ['走備援線',r=>`<input type="checkbox" name="backup" value="${r.o.id}" aria-label="${r.o.id} 走備援線" ${attrs({checked:o.backup.includes(r.o.id)})}>`]],open)}
    <div class="fields">
      <label>主線測試班次<select name="hours"><option value="8" ${o.hours===8?'selected':''}>每天 8 小時</option><option value="4" ${o.hours===4?'selected':''}>每天 4 小時（半班）</option></select></label>
      <label class="check"><input type="checkbox" name="absent" ${o.absent?'checked':''}>主線測試員 D2 缺班</label>
      <label class="check"><input type="checkbox" name="noBackup" ${o.noBackup?'checked':''}>備援線無合格測試員</label>
      <button>重新試算</button>
    </div></form>
    <p class="muted">勾選後按「重新試算」，比較完工日再由主管確認。急單排到產線最前；備援線另需兩人兩站。</p>`)}
  ${card('缺料未排入',table([['工單',x=>orderLink(x.orderId)],['交期',x=>md(x.due)],['原因',x=>esc(x.reason)],
    ['處理',x=>link('purchase',{},'去採購')]],shown.blocked,{empty:'所有已接工單皆已排入。'}),{note:'缺料不排，在途不算現貨'})}
  </div>
  <p class="muted">${DISCLAIMER}。排程沿用手機版班次規則逐單試算，依接單先後排入，交期只評估延誤，不做最佳化。</p>`
}

// ── 報價 ─────────────────────────────────────────────────────
function quoteSheet(c,r){
  const {quote:q,o,type}=r,k=q.customer
  return `<div class="sheetbar">${link('quote',{id:o.id},'← 返回報價明細')}<button type="button" data-ui="print">列印或存 PDF</button></div>
  <article class="sheet">
    <header><div><strong>盤務所</strong><small>${brand} ・ 試算・非正式報價</small></div><div class="right">QUOTATION・TWD<br>${esc(o.id)}-V${q.version}</div></header>
    <h2>客戶報價單</h2>
    <p>${esc(r.customer.name)}　｜　報價日 ${esc(o.quotedAt||c.s.today)}　｜　希望交期 ${esc(o.due)}</p>
    <table><thead><tr><th>品項</th><th class="num">數量</th><th class="num">單價</th><th class="num">金額</th></tr></thead><tbody>
      <tr><td>${esc(type.name)}（${esc(type.code)}）</td><td class="num">${o.qty} 台</td><td class="num">${money(q.panelPrice)}</td><td class="num">${money(q.panelPrice*o.qty)}</td></tr>
      <tr><td>包裝與運送</td><td class="num">1 式</td><td class="num">${money(k.shipping)}</td><td class="num">${money(k.shipping)}</td></tr>
    </tbody><tfoot>
      <tr><td colspan="3" class="num">未稅小計</td><td class="num">${money(k.subtotal)}</td></tr>
      <tr><td colspan="3" class="num">營業稅 5%</td><td class="num">${money(k.tax)}</td></tr>
      <tr class="total"><td colspan="3" class="num">含稅合計 NT$</td><td class="num">${money(k.total)}</td></tr></tfoot></table>
    <p>有效期 30 天，規格變更另行報價。</p>
    <footer>${DISCLAIMER}。本單僅供參考，不會實際下單或寄送。</footer>
  </article>`
}
function quote(c){
  const {q}=c
  const r=c.find(q.id)||c.list.findLast(x=>x.status==='已報價')||c.list.at(-1)
  if(q.print&&r.quote.locked)return quoteSheet(c,r)
  const v=r.quote,o=r.o
  const act=[]
  if(!o.acceptedAt){
    if(!v.locked||v.stale)act.push(button(v.locked?'修訂定稿':'定稿鎖價','lockQuote',{id:o.id},{disabled:!r.type.confirmed}))
    if(v.locked)act.push(button('接單轉工單','acceptOrder',{id:o.id},{disabled:v.stale}))
  }
  const hint=!r.type.confirmed&&!o.acceptedAt?'材料表為草稿，須先工程確認才能定稿。':v.stale?'材料表已變更，請修訂定稿後再接單。':''
  return `<div class="grid2 wide-left">
  ${card('報價列表',table([['單號',x=>link('quote',{id:x.o.id},esc(x.o.id))],['客戶',x=>esc(x.customer.name)],['盤型',x=>esc(x.type.code)],
    ['版本',x=>x.quote.locked?'V'+x.quote.version+(x.quote.stale?' '+badge('需修訂','warn'):''):badge('未定稿','')],
    ['未稅小計',x=>money(x.quote.subtotal),'num'],['毛利',x=>money(x.quote.margin),'num opt'],['狀態',x=>statusBadge(x.status)]
  ],c.list.filter(x=>!x.o.completedAt).reverse(),{rowAttr:x=>x===r?'class="selected"':''}),{note:'未完工訂單；金額僅供參考'})}
  ${card(`${esc(o.id)}　成本與毛利`,`
    <p>${esc(r.customer.name)}｜${esc(r.type.name)} ${o.qty} 盤　${v.locked?badge('V'+v.version+' 已鎖價','ok'):badge('未定稿試算','')}</p>
    ${table([['項目',x=>x[0]],['金額（NT$）',x=>money(x[1]),'num'],['占未稅報價',x=>pct(x[1]/v.subtotal),'num']],[
      ['材料成本（含損耗）',v.materials],['箱體、組裝與測試工時',v.process],['包裝與運送成本',v.shippingCost],['<b>總成本</b>',v.cost],
      ['<b>毛利</b>',v.margin],['<b>未稅報價</b>',v.subtotal]])}
    <dl class="facts">
      <div><dt>每盤單價</dt><dd>NT$ ${money(v.panelPrice)}</dd></div><div><dt>毛利率</dt><dd>${(v.marginRate*100).toFixed(1)}%</dd></div>
      <div><dt>營業稅 5%</dt><dd>NT$ ${money(v.tax)}</dd></div><div><dt>含稅合計</dt><dd><b>NT$ ${money(v.total)}</b></dd></div>
    </dl>
    ${hint?`<p class="hint">${hint}</p>`:''}
    <div class="actions">${act.join('')}${v.locked?link('quote',{id:o.id,print:1},'客戶報價單（可列印）'):''}${link('orders',{id:o.id},'看訂單')}</div>
    <p class="muted">成本與售價由手機版估料引擎計算：各報價項以毛利 25% 進位至元，稅 5% 四捨五入。客戶報價單只帶出白名單欄位，不含成本。</p>
    <h3>材料成本明細</h3>
    ${table([['料號',x=>esc(x.code)],['品名',x=>esc(x.name)],['需求',x=>x.demand+' '+esc(x.unit),'num'],['成本',x=>money(x.cost),'num']],v.rows)}
    <h3>版本紀錄</h3>
    ${table([['版本',(x,i)=>'V'+x.n],['材料表版次',x=>'V'+x.revision],['每盤端子數',x=>x.per,'num'],['含稅合計',x=>money(x.total),'num']],
      o.ledger.versions.map((x,i)=>({...x,n:i+1})),{empty:'尚未定稿'})}`,{cls:'detail'})}
  </div>`
}

// ── 報表 ─────────────────────────────────────────────────────
const REPORT_TABS=[['shortage','缺料'],['delivery','交期達成'],['turnover','庫存周轉'],['load','產線負荷']]
function reports(c){
  const {s,q,pos,plan}=c,tab=REPORT_TABS.some(([k])=>k===q.tab)?q.tab:'shortage'
  const head=tabs('#/reports?tab=',REPORT_TABS,tab)
  if(tab==='delivery'){
    const d=deliveryReport(s,plan)
    return head+tiles([['歷史準時率',pct(d.rate),`${d.onTime}／${d.total} 張`],['晚交張數',d.total-d.onTime,'已完工工單',d.total-d.onTime?'warn':''],
      ['未結預計晚交',d.openLate,`已排入 ${d.open.length} 張`,d.openLate?'bad':''],['缺料未排',d.blocked,'尚無完工日',d.blocked?'warn':'']])+
    `<div class="grid2">${card('每月交期達成',deliveryChart(d)+table([['月份',m=>m.month],['完工',m=>m.total,'num'],['準時',m=>m.onTime,'num'],
      ['晚交',m=>m.late,'num'],['準時率',m=>pct(m.rate),'num']],d.months))}
    ${card('未結工單預計交期',table([['工單',x=>orderLink(x.orderId)],['交期',x=>md(x.due)],['預計完工',x=>md(x.finishDate)],
      ['結果',x=>x.late?badge('晚 '+x.late+' 天','bad'):badge('準時','ok')]],d.open,{empty:'沒有已排入的工單'}),{note:'依現行排程'})}</div>`+
    card('已完工工單',table([['工單',x=>orderLink(x.orderId)],['客戶',x=>esc(customerOf(s,x.customerId).name)],['交期',x=>md(x.due)],['完工日',x=>md(x.completedAt)],
      ['結果',x=>x.onTime?badge('準時','ok'):badge('晚 '+x.lateDays+' 個工作日','bad')]],[...d.done].reverse()))
  }
  if(tab==='turnover'){
    const t=turnoverReport(s),days=60
    return head+`<div class="grid2">${card('庫存可用天數',barRows({label:'各料號庫存可用天數',unit:' 天',format:v=>Math.round(v),
      items:t.map(r=>({label:r.material.name,value:r.daysOfStock,note:'近期無領用'}))}),{note:`在庫 ÷ 近 ${days} 日平均日領用`})}
    ${card('庫存金額',barRows({label:'各料號庫存金額',format:v=>money(v),color:COLOR.aqua,items:t.map(r=>({label:r.material.name,value:r.value}))}),{note:'NT$，在庫量 × 單位成本'})}</div>`+
    card(`近 ${days} 日庫存周轉`,table([['料號',r=>esc(r.material.code)],['品名',r=>esc(r.material.name)],['單位',r=>esc(r.material.unit)],
      ['期初',r=>qty(r.begin),'num'],['淨領用',r=>qty(r.usage),'num'],['期末在庫',r=>qty(r.hand),'num'],['平均庫存',r=>qty(Math.round(r.average)),'num'],
      ['周轉次數',r=>r.turns==null?'—':r.turns.toFixed(1),'num'],['可用天數',r=>r.daysOfStock==null?'—':Math.round(r.daysOfStock),'num'],
      ['庫存金額',r=>money(r.value),'num']],t),{note:'周轉次數＝期間淨領用 ÷（期初＋期末）÷ 2；由異動紀錄重算'})
  }
  if(tab==='load'){
    const l=loadReport(s,plan)
    return head+tiles(l.lines.map(x=>[x.line+'負荷',pct(x.rate),`${x.minutes}／${x.available} 分鐘`,x.rate>.9?'warn':'']).concat([
      ['排程天數',plan.horizon,'個工作日'],['已排盤數',plan.items.reduce((n,x)=>n+x.panels,0),`${plan.items.length} 張工單`]]))+
    card('每日產線負荷',loadChart(l),{note:'已排工時 ÷ 可用工時，依現行排程'})+
    card('工站每日明細',table([['日期',x=>`D${x.day}　${md(x.date)}`],['產線',x=>x.line],['工站',x=>x.skill],['專員',x=>x.worker],
      ['已排分鐘',x=>x.minutes,'num'],['可用分鐘',x=>x.available,'num'],['負荷',x=>pct(x.available?x.minutes/x.available:null),'num'],
      ['工單',x=>x.orders.map(orderLink).join('、')||'<span class="muted">空檔</span>']],l.stations,{empty:'沒有已排入的工單'}))
  }
  const r=shortageReport(s,pos)
  const lines=r.flatMap(x=>x.orders.map(l=>({...l,material:x.material})))
  return head+tiles([['缺料料號',r.filter(x=>x.shortage>0).length,`共 ${r.length} 項`],['受影響工單',new Set(lines.map(l=>l.orderId)).size,'缺料不排入產線','bad'],
    ['尚未請購',r.filter(x=>x.suggest>0).length,'項料號',r.some(x=>x.suggest>0)?'bad':'']])+
  card('缺料涵蓋',shortageChart(r),{note:'各料號未結需求的來源占比'})+
  card('料號缺料彙總',table([['料號',x=>esc(x.material.code)],['品名',x=>esc(x.material.name)],['單位',x=>esc(x.material.unit)],['未結待領',x=>qty(x.pending),'num'],
    ['在庫',x=>qty(x.hand),'num'],['已留料',x=>qty(x.reserved),'num'],['缺料',x=>x.shortage?`<b class="bad">${qty(x.shortage)}</b>`:'0','num'],
    ['請購中',x=>qty(x.requested),'num'],['在途',x=>qty(x.transit),'num'],['尚未請購',x=>qty(x.uncovered),'num'],['建議請購',x=>qty(x.suggest),'num']],r))+
  card('工單缺料明細',table([['工單',l=>orderLink(l.orderId)],['料號',l=>esc(l.code)],['品名',l=>esc(l.material.name)],['需求',l=>qty(l.demand),'num'],
    ['已領',l=>qty(l.issued),'num'],['本單留料',l=>qty(l.reserved),'num'],['缺料',l=>`<b class="bad">${qty(l.shortage)}</b>`,'num']],lines,{empty:'沒有缺料工單'}))
}

const PAGES={'':dashboard,orders,bom,warehouse,purchase,schedule,quote,reports}
export function renderPage(s,hash){
  const {page,q}=parseRoute(hash)
  return {page,title:NAV.find(([p])=>p===page)[1],html:PAGES[page](context(s,q))}
}
export function renderApp(s,hash,flash=null){
  const {page,title,html}=renderPage(s,hash)
  return `<div class="shell">
  <aside class="side"><div class="sidein"><div class="brand">盤務所<small>${brand}</small></div>
    <nav aria-label="模組">${NAV.map(([p,label])=>`<a href="#/${p}" ${p===page?'aria-current="page"':''}>${label}</a>`).join('')}</nav>
    <p class="sidefoot">${DISCLAIMER}<br>無登入・不連外・資料僅存本分頁</p></div></aside>
  <div class="main">
    <header class="top"><h1>${title}</h1><span class="flag">範例資料・請勿填真資料</span>
      <span class="today">作業日 ${mdw(s.today)}</span><button type="button" class="alt" data-ui="reset">重設範例資料</button></header>
    ${flash?`<div class="toast ${flash.type}" role="status">${esc(flash.text)}</div>`:''}
    <main>${html}</main>
    <footer>${DISCLAIMER}。資料僅存本分頁，所有客戶、訂單、料號數量與金額僅供參考；不會真實下單、寄送或上傳。重整或關閉分頁即恢復範例資料。</footer>
  </div></div>`
}
