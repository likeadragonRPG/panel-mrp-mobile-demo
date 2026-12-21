import {board} from './board.js'
import {initial,estimate,stock,transact,customer,preview} from './ledger.js'
const main=document.querySelector('main')
const money=n=>n.toLocaleString('zh-TW')
const btn=(name,alt=false)=>`<button class="${alt?'alt':''}">${name}</button>`
const pair=(k,v)=>`<div class="pair"><span>${k}</span><b>${v}</b></div>`
const metrics=data=>`<div class="metrics">${Object.entries(data).map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join('')}</div>`
const hero=(label,total)=>`<article>${label}<h1>NT$ ${money(total)}</h1></article>`
let s=initial()
function invoice({panels,unit,shipping,subtotal,tax,total}){
  main.innerHTML=`<header>示範配盤工廠　／　虛構試用</header>
  <section><small>QUOTATION　·　TWD</small><h2>客戶報價單</h2>示範客戶乙｜輸送線控制盤
  <p>標準控制盤 A</p>${pair(panels+' 台 × '+money(unit),money(panels*unit))}
  ${pair('包裝與運送 × 1',money(shipping))}
  ${pair('未稅小計',money(subtotal))}${pair('營業稅 5%',money(tax))}
  ${hero('含稅合計',total)}<p>有效期 30 天，規格變更另行報價。</p></section>
  <nav>${btn('返回',true)}${btn('列印或存 PDF')}</nav>`
  scrollTo(0,0)
}
function warehouse(){
  const t=stock(s)
  return `<article>工單 01　／　端子台 TB-25<h1>待領 ${t.pending} 個</h1>已領 ${s.issued}　·　需求 ${s.panels*s.per}</article>
  <section>${metrics({在庫:t.hand,他單留:15,本單留:t.reserved,已訂未到:s.ordered,缺料:t.shortage,建議訂:t.buy})}
  <p>登記已訂 → 到貨補留 → 領料或退料</p>
  <label>數量（個）<input inputmode="numeric" value="${t.buy||s.ordered||t.reserved||s.issued}"></label>
  <nav>${['登記已訂','到貨補留','領料','退料'].map(x=>btn(x)).join('')}</nav></section>`
}
function plan(q){
  const c=estimate(s),t=stock(s)
  return `<article>控制盤 A · ${s.panels} 盤 · 4 模組/盤
  <h1>端子缺 ${t.shortage} 個</h1>每盤 ${s.per} 個　×　${s.panels} 盤　＝　${t.pending} 個</article>
  <section>${metrics({在庫:45,他單留:15,可用:30,總需:t.pending,缺料:t.shortage,建議訂:t.buy})}
  ${q?'':`<label>盤數<input inputmode="numeric" value="${s.panels}">${btn('估料')}</label>`}
  <details><summary>材料表 V${s.revision} · ${s.confirmed?'工程已確認':'草稿待確認'}</summary>
  ${c.rows.map(r=>pair(r.name+' × '+r.each,r.demand+r.unit+' · 建議訂 '+r.buy)).join('')}
  <p>總需含損耗。建議量計入包裝、安全庫存與在途。</p></details>
  ${btn('變更端子',true)} ${s.confirmed?'':btn('工程確認')}</section>
  <section><small>內部試算　／　毛利 25%</small>
  ${pair('全部材料',money(c.materials))}${pair('其中端子',money(c.rows[0].cents/100))}
  ${pair('含箱體、工測與運送總成本',money(c.cost))}
  ${pair('含稅報價','NT$ '+money(c.total))}
  <nav>${btn(q?'修訂定稿':'定稿鎖價')}</nav></section>`
}
function render(){
  const q=s.versions.at(-1)
  main.innerHTML=`<header>盤務所 <small>虛構示範</small>${btn('重設',true)}</header>
  <aside>勿填真資料 · 無真實下單或寄送<br>僅存本分頁，重整、離頁或關閉即清除</aside>
  <p>01 估料　→　02 鎖價接單　→　03 庫房</p>
  ${s.accepted?warehouse()+'<section id="schedule"></section>':''}
  ${q?`<section>V${s.versions.length} 已鎖價 · NT$ ${money(q.total)}
  <nav>${btn('客戶報價單',true)}${s.accepted?'':btn('接單轉工單')}</nav></section>`:''}
  ${s.accepted?'':plan(q)}
  <section><details><summary>異動紀錄（${s.history.length}）</summary>${s.history.join('<br>')||'尚無異動'}</details>
  <details><summary>CSV 虛構預覽</summary>缺欄及空白保留原值，明確零更新。<pre>${preview('單位成本,安全庫存\n,0')}</pre></details>
  <details><summary>iPhone 加入主畫面</summary>Safari 開啟網址 → 分享（或先點頁面選單、更多）→ 往下選加入主畫面 → 若有「打開為網頁 App」請開啟 → 加入。需連線載入。</details></section>`
  if(s.accepted)board(s)
}
main.onclick=e=>{
  if(e.target.tagName!=='BUTTON')return
  const action=e.target.textContent
  if(action==='客戶報價單'){
    const saved=[...main.childNodes]
    invoice(customer(s.versions.at(-1)))
    main.querySelector('button').onclick=event=>{
      event.stopPropagation()
      main.replaceChildren(...saved)
    }
    return
  }
  if(action==='列印或存 PDF')return print()
  if(action==='重設'){
    if(!confirm('清除本頁全部異動並恢復示範資料？'))return
    s=initial()
  }else if(action!=='返回'){
    const input=main.querySelector('input')?.value
    try{s=transact(s,action,/^\d+$/.test(input)?Number(input):NaN)}
    catch(err){return alert(err.message)}
  }
  render()
  scrollTo(0,0)
}
main.oninput=()=>{
  if(!s.accepted)main.querySelectorAll('button').forEach(b=>{
    b.disabled=!['重設','估料'].includes(b.textContent)
  })
}
function reset(){s=initial();render()}
addEventListener('pagehide',reset)
addEventListener('pageshow',e=>{if(e.persisted)reset()})
render()
