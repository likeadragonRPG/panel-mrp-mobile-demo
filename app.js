import {board} from './board.js'
import {html,raw,lines} from './html.js'
import {brand,estimate,stock,customer,preview,bomOf,partOf,primaryOf,primaryInfo,lineOf,lacks,needOf} from './ledger.js'
import {create,act,find,overview,parts,resolve,move,partInfo,saveType,addOrder} from './factory.js'
import {answer,examples} from './voice.js'
import {svg,decodeImage} from './barcode.js'
import {readFile,trial,maxBytes,limitErrors,byType} from './importer.js'

const main=document.querySelector('main')
const money=n=>n.toLocaleString('zh-TW')
const btn=(name,alt=false)=>html`<button class="${alt?'alt':''}">${name}</button>`
const pair=(k,v)=>html`<div class="pair"><span>${k}</span><b>${v}</b></div>`
const metrics=data=>html`<div class="metrics">${Object.entries(data).map(([k,v])=>html`<div>${k}<strong>${v}</strong></div>`)}</div>`
const hero=(label,total)=>html`<article>${label}<h1>NT$ ${money(total)}</h1></article>`
const tabs=[['home','總覽'],['scan','掃碼領料'],['voice','打字查詢'],['import','匯入試算']]

let f,view,current,scan,talk,data,pick,camera=null
const num=v=>Number.isInteger(v)?String(v):v.toFixed(1)
const label=x=>x.code==='TB-25'?'端子':x.name
const emptyImport=()=>({bom:null,stock:null,errors:[],notice:'',panels:10,result:null,group:'',saved:null})
function blank(){
  stopCamera()
  globalThis.speechSynthesis?.cancel()
  f=create()
  view='home'
  current='01'
  pick=null
  scan={order:null,part:null,note:'',tone:''}
  talk={log:[],source:'demo',auto:true}
  data=emptyImport()
}

// ── 總覽 ──
function home(){
  const o=overview(f)
  const tile=(k,v,hot)=>html`<div class="${hot?'hot':''}">${k}<strong>${v}</strong></div>`
  const card=x=>html`<div class="order ${x.late||x.lacks.length&&x.accepted?'bad':x.lacks.length?'warn':''}">
    <div class="pair"><b>工單 ${x.id}</b><span class="tag">${x.stage}</span></div>
    <p>${x.customer}｜${x.product}<br>${x.typeName} · ${x.panels} 盤 · ${x.line}</p>
    <p>承諾 D${x.due}　${x.finish?`預計 D${x.finish} · ${x.late?'晚 '+x.late+' 天':'準時'}`:'尚未排程'}</p>
    <p class="${x.lacks.length?'lack':''}">${x.lacks.length?x.lacks.map(l=>`${label(l)}缺 ${num(l.shortage)} ${l.unit}`).join('、'):
      x.accepted?`材料表 ${x.items} 項齊料 · ${x.primary.name}待領 ${x.pending}`:`材料表 ${x.items} 項不缺`}</p>
    <button data-act="open" data-id="${x.id}">開啟工單 ${x.id}</button></div>`
  const days=Array.from({length:o.horizon},(_,i)=>html`<th>D${i+1}</th>`)
  const line=x=>html`<tr><th>${x.name}<br><small>工單 ${x.id}</small></th>${x.idle?html`<td colspan="${o.horizon+1}">${x.idle}</td>`:
    html`${x.days.map(n=>html`<td class="${n>50?'full':n?'half':''}">${n?n+'%':'·'}</td>`)}<td>${x.load}%</td>`}</tr>`
  return html`<section><small>全廠總覽 · ${o.orders.length} 張訂單</small><h2>今日概況</h2>
    <div class="metrics kpi">${tile('訂單',o.orders.length+' 張')}${tile('缺料',o.short+' 張',o.short)}${tile('晚交',o.late+' 張',o.late)}
    ${tile('端子在庫',o.pool.hand)}${tile('已留',o.pool.reserved)}${tile('未留可用',o.pool.free)}</div></section>
  <section><h2>警示（${o.alerts.length}）</h2>${o.alerts.length?html`<ul class="alerts">${o.alerts.map(a=>
    html`<li class="${a.level}"><b>${a.kind}</b>${a.text}</li>`)}</ul>`:'目前沒有警示。'}</section>
  <div class="cards">${o.orders.map(card)}</div>
  <section><h2>產線負荷</h2><div class="gridscroll"><table class="grid"><tr><th>產線</th>${days}<th>平均</th></tr>
    ${o.lines.map(line)}</table></div>
    <small>負荷＝當日排入工時 ÷ 兩站各 8 小時。每張工單專屬一線、獨立試算，沒有跨單排程。</small></section>
  <section><details><summary>盤型材料表（${f.types.length} 種）</summary>
    <p>每種盤型各有一張獨立材料表、工時與箱體費。估料、報價、留料、缺料與排程都依工單自己的盤型計算。</p>
    ${f.types.map(t=>html`<details class="type"><summary>${t.name}　${t.code} · ${t.lines.length} 項 · 第 ${t.revision} 版${t.imported?' · 匯入':''}</summary>
    <div class="gridscroll"><table class="grid"><tr><th>料</th><th>每盤用量</th><th>單價</th></tr>
    ${t.lines.map(([code,each])=>{const p=t.parts?.[code]??partInfo(f,code);return html`<tr><th>${p.name}<br><small>${code}</small></th><td>${each} ${p.unit}</td><td>${p.price}</td></tr>`})}
    </table></div><small>每盤每站 ${t.minutes} 分鐘 · 組配 ${t.hours} 小時 · 箱體 ${money(t.box)} · 測試 ${money(t.test)}（範例）</small>
    <nav><button class="alt" data-act="new-order" data-type="${t.code}">用此盤型開估料單</button></nav></details>`)}</details></section>
  <section><details><summary>料件庫存（${Object.keys(f.origin).length} 項）</summary><div class="gridscroll"><table class="grid">
    <tr><th>料</th><th>在庫</th><th>已留</th><th>可用</th><th>在途</th><th>缺</th></tr>
    ${parts(f).map(p=>html`<tr class="${p.shortage?'lackrow':''}"><th>${p.name}<br><small>${p.code}</small></th><td>${num(p.hand)} ${p.unit}</td><td>${num(p.reserved)}</td>
      <td>${num(p.free)}</td><td>${num(p.incoming)}</td><td>${p.shortage?num(p.shortage):'·'}</td></tr>`)}
    </table></div>每個料都追蹤在庫、留料與領退。所有工單共用同一個庫房，同一料依接單先後留料，已留的料不被後單動用。</details></section>`
}

// ── 單張工單：估料、鎖價、庫房、排程 ──
function invoice({panels,unit,shipping,subtotal,tax,total},s){
  main.innerHTML=''+html`<header>盤務所 <small class="signature">${brand}</small></header>
  <section><small>QUOTATION　·　TWD · 試算，非正式報價</small><h2>客戶報價單</h2>${s.customer}｜${s.product}
  <p>${bomOf(s).name}</p>${pair(panels+' 台 × '+money(unit),money(panels*unit))}
  ${pair('包裝與運送 × 1',money(shipping))}
  ${pair('未稅小計',money(subtotal))}${pair('營業稅 5%',money(tax))}
  ${hero('含稅合計',total)}<p>有效期 30 天，規格變更另行報價。</p></section>
  <nav>${btn('返回',true)}${btn('列印或存 PDF')}</nav>`
  scrollTo(0,0)
}
function warehouse(s){
  const lines=bomOf(s).lines,code=lines.some(x=>x[0]===pick)?pick:lacks(s)[0]?.code??primaryOf(s)
  pick=code
  const t=stock(s,code),p=partOf(s,code),l=lineOf(s,code)
  return html`<article>工單 ${s.id}　／　${p.name} ${code}<h1>待領 ${num(t.pending)} ${p.unit}</h1>已領 ${num(l.issued)}　·　需求 ${num(needOf(s,code))}</article>
  <section><label>料件<select name="pick">${lines.map(([c])=>{const x=stock(s,c),q=partOf(s,c)
    return html`<option value="${c}" ${c===code?'selected':''}>${q.name} ${c}${x.shortage?' · 缺 '+num(x.shortage):x.pending?' · 待領 '+num(x.pending):' · 已領齊'}</option>`})}</select></label>
  ${metrics({在庫:num(t.hand),他單留:num(t.hand-t.available),本單留:num(t.reserved),已訂未到:num(l.ordered),缺料:num(t.shortage),建議訂:num(t.buy)})}
  <p>登記已訂 → 到貨補留 → 領料或退料</p>
  <label>數量（${p.unit}）<input inputmode="decimal" value="${t.buy||l.ordered||t.reserved||l.issued}"></label>
  <nav>${['登記已訂','到貨補留','領料','退料'].map(x=>btn(x))}</nav>
  <p>整張材料表一次處理（${bomOf(s).name} ${lines.length} 項，${lacks(s).length?'缺 '+lacks(s).length+' 項':'全部齊料'}）</p>
  <nav>${['缺料全訂','全部到貨','整單領料'].map(x=>btn(x,true))}</nav>
  <details><summary>本單材料表領用狀況</summary><div class="gridscroll"><table class="grid"><tr><th>料</th><th>需求</th><th>已領</th><th>本單留</th><th>缺</th></tr>
  ${lines.map(([c])=>{const x=stock(s,c),q=partOf(s,c);return html`<tr class="${x.shortage?'lackrow':''}"><th>${q.name}<br><small>${c}</small></th><td>${num(needOf(s,c))} ${q.unit}</td>
    <td>${num(lineOf(s,c).issued)}</td><td>${num(x.reserved)}</td><td>${x.shortage?num(x.shortage):'·'}</td></tr>`})}</table></div></details>
  <nav><button class="alt" data-act="scan-order">改用條碼領退料</button></nav></section>`
}
function plan(s,q){
  const p=primaryInfo(s),c=estimate(s),t=stock(s),lack=lacks(s),others=lack.filter(x=>x.code!==primaryOf(s))
  return html`<article>${bomOf(s).name} · ${s.panels} 盤 · 材料表 ${c.rows.length} 項
  <h1>${p.name}缺 ${t.shortage} ${p.unit}${others.length?`，另缺 ${others.length} 項`:''}</h1>每盤 ${s.per} ${p.unit}　×　${s.panels} 盤　需求（含損耗）${needOf(s,p.code)} ${p.unit}</article>
  <section>${metrics({在庫:t.hand,他單留:t.hand-t.available,可用:t.available,總需:t.pending,缺料:t.shortage,建議訂:t.buy})}
  ${others.length?html`<p class="lack">${others.map(x=>`${x.name}缺 ${num(x.shortage)} ${x.unit}`).join('、')}</p>`:''}
  ${q?'':html`<label>盤數<input inputmode="numeric" value="${s.panels}">${btn('估料')}</label>`}
  <details><summary>材料表 V${s.revision} · ${s.confirmed?'工程已確認':'草稿待確認'}</summary>
  ${c.rows.map(r=>pair(r.name+' × '+r.each,r.demand+r.unit+' · 建議訂 '+r.buy))}
  <p>這是${bomOf(s).name}自己的材料表。總需含損耗。建議量依全廠實際可用量，計入包裝、安全庫存與在途。</p></details>
  ${btn(p.code==='TB-25'?'變更端子':'變更主料',true)} ${s.confirmed?'':btn('工程確認')}</section>
  <section><small>內部試算　／　毛利 25%</small>
  ${pair('全部材料',money(c.materials))}${pair('其中'+p.name,money(c.rows[0].cents/100))}
  ${pair('含箱體、工測與運送總成本',money(c.cost))}
  ${pair('含稅報價','NT$ '+money(c.total))}
  <nav>${btn(q?'修訂定稿':'定稿鎖價')}</nav></section>`
}
function order(){
  const s=find(f,current),q=s.versions.at(-1)
  return html`<div id="order"><nav><button class="alt" data-view="home">← 返回總覽</button></nav>
  <section><small>工單 ${s.id} · ${s.line}</small><h2>${s.customer}｜${s.product}</h2>
  01 估料　→　02 鎖價接單　→　03 庫房　→　04 排程</section>
  ${s.accepted?[warehouse(s),raw('<section id="schedule"></section>')]:''}
  ${q?html`<section>V${s.versions.length} 已鎖價 · NT$ ${money(q.total)}
  <nav>${btn('客戶報價單',true)}${s.accepted?'':btn('接單轉工單')}</nav></section>`:''}
  ${s.accepted?'':plan(s,q)}</div>`
}

// ── 條碼領退料 ──
function scanView(){
  const ready=f.orders.filter(s=>s.accepted)
  if(!find(f,scan.order)?.accepted)scan.order=ready[0]?.id??null
  return html`<section id="scan"><small>條碼領退料 · 材料表上的料都可領退</small><h2>掃碼領料／退料</h2>
  <label>工單<select name="order">${f.orders.map(s=>html`<option value="${s.id}" ${s.accepted?'':'disabled'}
    ${s.id===scan.order?'selected':''}>工單 ${s.id} · ${s.accepted?s.customer:'未接單'}</option>`)}</select></label>
  <nav><button data-act="camera">開啟相機掃描</button><button class="alt" data-view="sheet">範例條碼表</button></nav>
  <div class="camera" hidden><video playsinline muted></video><button class="alt" data-act="camera-off">關閉相機</button></div>
  <p id="scan-status" role="status">可掃工單條碼或料號條碼。相機不能用、被拒絕或不支援時，請在下面手動輸入。</p>
  <label>料號或條碼內容<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="例如 TB-25"></label>
  <nav><button data-act="lookup">查料號</button></nav>
  <div id="scan-info">${scanInfo()}</div>
  <p class="fine">相機影像只在這台裝置上辨識，不上傳。優先用瀏覽器內建條碼辨識，沒有時用站內的 Code 128 解碼。</p></section>`
}
function scanInfo(){
  const s=find(f,scan.order),p=scan.part
  let card=''
  const t=p&&s?stock(s,p.code):null
  if(t){
    const l=lineOf(s,p.code)
    card=html`<div class="found"><b>${p.name} ${p.code}</b>　工單 ${s.id}
    ${metrics({在庫:num(t.hand),本單留:num(t.reserved),待領:num(t.pending),已領:num(l.issued)})}</div>
    <label>數量（${p.unit}）<input name="qty" inputmode="decimal" value="${t.reserved||l.issued||''}"></label>
    <nav><button data-act="move">領料</button><button data-act="move">退料</button></nav>`
  }else if(p){
    const x=parts(f).find(x=>x.code===p.code)
    card=html`<div class="found"><b>${p.name} ${p.code}</b>　全廠在庫 ${num(x.hand)} ${x.unit} · 已留 ${num(x.reserved)} · 可用 ${num(x.free)} · 在途 ${num(x.incoming)}<br>
    ${s?`這個料不在工單 ${s.id} 的材料表（${bomOf(s).name}），不能領退。用到它的工單：${x.users.join('、')||'無'}。`:'沒有已接單的工單可領退料。'}</div>`
  }
  return html`${scan.note?html`<p class="note ${scan.tone}" role="alert">${scan.note}</p>`:''}${card}`
}
function paintScan(){
  const box=main.querySelector('#scan-info')
  if(!box)return
  box.innerHTML=''+scanInfo()
  main.querySelector('#scan select').value=scan.order??''
}
// 回傳 true 表示可繼續掃下一張（剛掃的是工單條碼）
function handleCode(text){
  const hit=resolve(f,text)
  scan.tone='bad'
  if(hit.error)scan.note=hit.error
  else if(hit.order&&!hit.order.accepted)scan.note=`工單 ${hit.order.id} 尚未接單，不能領退料。`
  else if(hit.order){
    scan.order=hit.order.id
    scan.note=`已切換到工單 ${hit.order.id}。請接著掃料號。`
    scan.tone='ok'
  }else{
    scan.part=hit.part
    scan.note=`已讀到 ${hit.part.name} ${hit.part.code}。`
    scan.tone='ok'
  }
  paintScan()
  return Boolean(hit.order)||Boolean(hit.error)
}
const status=(id,text)=>{
  const el=main.querySelector(id)
  if(el)el.textContent=text
}
function cameraError(err){
  switch(err?.name){
    case 'NotAllowedError':
    case 'SecurityError': return '相機權限被拒絕。請在瀏覽器設定允許相機，或在下面手動輸入料號。'
    case 'NotFoundError':
    case 'OverconstrainedError': return '找不到可用的相機。請在下面手動輸入料號。'
    case 'NotReadableError':
    case 'AbortError': return '相機被其他程式占用或無法啟動。請在下面手動輸入料號。'
    default: return '相機無法使用。請在下面手動輸入料號。'
  }
}
function stopCamera(){
  if(!camera)return
  clearTimeout(camera.timer)
  camera.stream.getTracks().forEach(t=>t.stop())
  camera=null
  const box=main.querySelector?.('.camera')
  if(box)box.hidden=true
}
async function startCamera(){
  stopCamera()
  if(!globalThis.navigator?.mediaDevices?.getUserMedia)
    return status('#scan-status','這個瀏覽器或連線方式不能用相機（需要 HTTPS）。請在下面手動輸入料號。')
  status('#scan-status','正在請求相機權限…')
  let stream
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:false,
      video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}})
  }catch(err){return status('#scan-status',cameraError(err))}
  const box=main.querySelector('.camera')
  if(view!=='scan'||!box)return stream.getTracks().forEach(t=>t.stop())
  const video=box.querySelector('video')
  camera={stream,timer:0}
  video.srcObject=stream
  box.hidden=false
  try{await video.play()}catch{}
  let detector=null
  try{
    if('BarcodeDetector' in globalThis&&(await BarcodeDetector.getSupportedFormats()).includes('code_128'))
      detector=new BarcodeDetector({formats:['code_128']})
  }catch{}
  status('#scan-status',`相機已開啟，使用${detector?'瀏覽器內建條碼辨識':'站內 Code 128 解碼'}。請把條碼橫放在畫面中央。`)
  const canvas=document.createElement('canvas'),pen=canvas.getContext('2d',{willReadFrequently:true})
  const tick=async()=>{
    if(camera?.stream!==stream)return
    let text=null
    if(video.readyState>=2&&video.videoWidth){
      if(detector){
        try{text=(await detector.detect(video))[0]?.rawValue??null}catch{detector=null}
      }
      if(!text){
        canvas.width=Math.min(960,video.videoWidth)
        canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth)
        pen.drawImage(video,0,0,canvas.width,canvas.height)
        text=decodeImage(pen.getImageData(0,0,canvas.width,canvas.height))
      }
    }
    if(camera?.stream!==stream)return
    if(text){
      navigator.vibrate?.(60)
      if(!handleCode(text)){
        stopCamera()
        return status('#scan-status','已讀到料號，相機已關閉。要再掃請按「開啟相機掃描」。')
      }
    }
    camera.timer=setTimeout(tick,text?1500:160)
  }
  tick()
}

// ── 打字查庫存（可朗讀回答）──
function voiceData(){
  if(talk.source==='import'&&data.result)return {source:'import',parts:data.result.rows}
  const o=overview(f)
  return {source:'demo',parts:parts(f),orders:o.orders,lines:o.lines,horizon:o.horizon}
}
const voiceLog=()=>talk.log.length?talk.log.map(x=>html`<div class="qa"><b>問</b>${x.q}<br><b>答</b>${lines(x.a.split('\n'))}</div>`):html`<div class="qa">還沒有查詢。</div>`
function voiceView(){
  const tts='speechSynthesis' in globalThis
  if(!data.result)talk.source='demo'
  return html`<section id="voice"><small>打字查庫存 · 規則比對，未使用 AI</small><h2>打字查庫存（可朗讀回答）</h2>
  ${data.result?html`<label>查詢範圍<select name="source"><option value="demo">範例資料</option>
    <option value="import" ${talk.source==='import'?'selected':''}>匯入資料（${data.result.rows.length} 項）</option></select></label>`:''}
  <label class="stack">問題<input name="q" enterkeyhint="search" autocomplete="off" placeholder="例如：端子還剩多少"></label>
  <nav><button data-act="ask">查詢</button></nav>
  <p id="voice-status" role="status">輸入問題後按「查詢」，或點下面的範例。</p>
  <div class="chips">${examples.map(x=>html`<button class="alt" data-act="example">${x}</button>`)}</div>
  <div id="voice-log" aria-live="polite">${voiceLog()}</div>
  <nav><button class="alt" data-act="speak" ${tts?'':'disabled'}>朗讀回答</button><button class="alt" data-act="hush" ${tts?'':'disabled'}>停止朗讀</button></nav>
  <label class="check"><input type="checkbox" name="auto" ${talk.auto?'checked':''} ${tts?'':'disabled'}>查到後自動朗讀${tts?'':'（這個瀏覽器不支援朗讀）'}</label>
  <p class="fine">這是規則比對查詢，不是正式 AI，只看得懂庫存、缺料、工單與產線這幾類問法。本站沒有接任何 AI 服務，也不送出資料。
  目前不使用麥克風，也沒有語音輸入。朗讀回答用的是瀏覽器或系統內建的文字轉語音。</p></section>`
}
function speak(text){
  if(!('speechSynthesis' in globalThis)||!text)return
  speechSynthesis.cancel()
  const say=new SpeechSynthesisUtterance(text)
  say.lang='zh-TW'
  speechSynthesis.speak(say)
}
function ask(text){
  const q=String(text??'').trim().slice(0,80)
  const a=answer(q,voiceData()).text
  talk.log.unshift({q:q||'（空白）',a})
  talk.log.length=Math.min(talk.log.length,5)
  const box=main.querySelector('#voice-log')
  if(box)box.innerHTML=''+html`${voiceLog()}`
  if(talk.auto)speak(a)
}
// ── 匯入 BOM 與庫存表 ──
// 目前選定的那張材料表（一份檔可依「盤型」欄放多張）
function groupOf(){
  const groups=byType(data.bom.items)
  return groups.find(g=>g.type===data.group)??groups[0]
}
function runTrial(){
  data.result=null
  if(!data.bom)return
  try{data.result=trial(groupOf().items,data.stock?.items,data.panels)}
  catch(err){data.errors=[err.message]}
}
function importView(){
  const loaded=(t,label)=>pair(label,t?html`已載入 ${t.items.length} 項<br><small>${t.file}</small>`:'尚未匯入')
  const r=data.result
  const groups=data.bom?byType(data.bom.items):[],group=data.bom?groupOf():null
  const n=v=>Number.isInteger(v)?v:v.toFixed(1)
  return html`<section id="import"><small>匯入試算 · 規則試算</small><h2>匯入 BOM 與庫存表</h2>
  <p>檔案只在這台裝置的瀏覽器裡解析，不上傳、不連外。資料只放在本分頁的記憶體，重整、離頁或按重設就清除。</p>
  <label class="stack">選擇 Excel（.xlsx）或 CSV，可一次選多個
  <input type="file" name="files" multiple accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
  <p>範本（內容為範例資料）：<br><a download href="./templates/panel-template.xlsx">Excel 範本（BOM＋庫存兩個工作表）</a><br>
  <a download href="./templates/bom-template.csv">BOM CSV 範本</a>　<a download href="./templates/stock-template.csv">庫存 CSV 範本</a><br>
  <a download href="./templates/bom-types-template.csv">多盤型 BOM CSV 範本（含「盤型」欄）</a></p>
  ${loaded(data.bom,'BOM')}${loaded(data.stock,'庫存表')}
  ${data.errors.length?html`<div class="errors" role="alert"><b>匯入失敗，原有資料沒有更動（${data.errors.length} 項問題）</b>
    <ol>${data.errors.slice(0,20).map(x=>html`<li>${x}</li>`)}</ol>
    ${data.errors.length>20?`另有 ${data.errors.length-20} 項，請先修正上面的再匯入。`:''}</div>`:''}
  ${data.notice?html`<p class="note ok" role="status">${data.notice}</p>`:''}
  ${data.bom?html`${groups.length>1?html`<label>這份檔有 ${groups.length} 張材料表<select name="group">${groups.map(g=>
    html`<option value="${g.type}" ${g.type===group.type?'selected':''}>${g.type||'未指定盤型'}（${g.items.length} 項）</option>`)}</select></label>`:''}
  <label>盤數<input name="panels" inputmode="numeric" value="${data.panels}"></label>
  <nav><button data-act="trial">試算</button><button class="alt" data-act="clear-import">清除匯入資料</button></nav>
  <h3>存成盤型</h3>
  <p>把這張材料表（${group.items.length} 項）指定給既有盤型，或新增一種盤型。之後可用它開估料單，估料、報價、留料與排程都依這張表。</p>
  <label>盤型代號<input name="typecode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" value="${group.type||'PNL-X1'}"></label>
  <label>盤型名稱<input name="typename" autocomplete="off" maxlength="30" value="${f.types.find(t=>t.code===group.type)?.name||'匯入盤型'}"></label>
  <p class="fine">既有盤型：${f.types.map(t=>t.code).join('、')}。代號相同會更新該盤型，不同則新增。需要每列都有單價。工時與箱體費沿用原盤型，新增時用控制盤 A 的範例值。</p>
  <nav><button data-act="save-type">存成盤型</button>${data.saved?html`<button class="alt" data-act="new-order" data-type="${data.saved}">用 ${data.saved} 開估料單</button>`:''}</nav>`:
    data.stock?raw('<p>再匯入 BOM 就能試算。</p>'):''}
  <details><summary>欄位說明</summary>BOM 必填「料號、每盤用量」，選填「盤型、品名、單位、損耗率%、單價」。有「盤型」欄時，一份檔可放多張材料表，同一盤型內料號不可重複。
  庫存表必填「料號、在庫」，選填「品名、單位、已留、在途、安全庫存、包裝量」。第一列是標題，欄位順序不限。
  數字不可為負，損耗率可寫 5 或 5%。檔案上限 5 MB、2000 列資料、256 欄，單格 2000 字。Excel 只讀儲存格的值，不重算公式。</details></section>
  ${r?html`<section id="result"><small>匯入資料試算 · ${r.panels} 盤</small><h2>${r.short?`缺 ${r.short} 項料`:'材料都夠'}</h2>
  ${r.warnings.length?html`<aside>${lines(r.warnings.slice(0,5))}${r.missing>5?html`<br>另有 ${r.missing-5} 項`:''}</aside>`:''}
  <div class="gridscroll"><table class="grid"><tr><th>料號／品名</th><th>需求</th><th>可用</th><th>在途</th><th>缺料</th><th>建議訂</th></tr>
  ${r.rows.map(x=>html`<tr class="${x.shortage?'lackrow':''}"><th>${x.code}<br><small>${x.name}</small></th><td>${n(x.demand)} ${x.unit}</td>
    <td>${n(x.free)}</td><td>${n(x.incoming)}</td><td>${x.shortage?n(x.shortage):'·'}</td><td>${x.buy?n(x.buy):'·'}</td></tr>`)}
  </table></div>
  <p>${r.materials===null?'部分料沒有單價，不計材料成本。':`材料成本 NT$ ${money(r.materials)}（需求 × 單價，不含工資與管銷）。`}<br>
  需求含損耗，有損耗進位到小數一位，沒有損耗進位到整數。可用＝在庫－已留。建議訂計入安全庫存、在途與包裝量。規則試算，未使用 AI。</p></section>`:''}`
}
async function importFiles(files){
  const errors=[],tables=[]
  if(files.length>10){files=[];errors.push('一次最多選 10 個檔案。')}
  for(const file of files){
    // 先看大小，過大的檔不讀進記憶體
    if(file.size>maxBytes){
      errors.push(`${file.name.slice(0,60)}：檔案超過 5 MB，請縮小後再匯入。`)
      continue
    }
    try{
      const r=await readFile(file.name,new Uint8Array(await file.arrayBuffer()))
      errors.push(...r.errors)
      tables.push(...r.tables)
    }catch{errors.push(`${file.name}：檔案讀不到，請重新選擇。`)}
  }
  for(const kind of ['bom','stock']){
    const same=tables.filter(t=>t.kind===kind)
    if(same.length>1)errors.push(`一次只能匯入一份${same[0].label}，這次有 ${same.length} 份（${same.map(t=>t.file).join('、')}）。`)
  }
  data.notice=''
  data.errors=limitErrors(errors)
  // 全部成功才替換
  if(!errors.length&&tables.length){
    for(const t of tables)data[t.kind]=t
    if(tables.some(t=>t.kind==='bom')){data.group='';data.saved=null}
    data.notice=`已匯入 ${tables.map(t=>`${t.label} ${t.items.length} 項`).join('、')}。`
    runTrial()
  }
  if(view==='import')render()
}

// ── 範例條碼表 ──
function sheetView(){
  const code=(text,label)=>html`<figure>${/^[ -~]+$/.test(text)?raw(svg(text)):"無法製碼，請手動輸入"}<figcaption><b>${text}</b>　${label}</figcaption></figure>`
  return html`<section id="sheet"><small>範例條碼表 · Code 128 · 範例資料</small><h2>範例條碼</h2>
  <p class="noprint">用另一支手機開「掃碼領料」來掃這一頁，或印出來使用。先掃工單，再掃料號。</p>
  <nav><button data-act="print">列印條碼表</button><button class="alt" data-view="scan">返回掃碼</button></nav>
  <h3>工單</h3><div class="codes">${f.orders.map(s=>code('WO-'+s.id,`工單 ${s.id} ${s.customer}`))}</div>
  <h3>料號</h3><div class="codes">${Object.keys(f.origin).map(c=>code(c,partInfo(f,c).name))}</div></section>`
}

function footer(){
  const history=view==='order'?find(f,current).history:f.orders.flatMap(s=>s.history.map(h=>`工單 ${s.id}｜${h}`))
  return html`<section class="noprint"><details><summary>異動紀錄（${history.length}）</summary>${history.length?lines(history):'尚無異動'}</details>
  <details><summary>CSV 範例預覽</summary>缺欄及空白保留原值，明確零更新。<pre>${preview('單位成本,安全庫存\n,0')}</pre></details>
  <details><summary>iPhone 加入主畫面</summary>Safari 開啟網址 → 分享（或先點頁面選單、更多）→ 往下選加入主畫面 → 若有「打開為網頁 App」請開啟 → 加入。需連線載入。</details>
  <details><summary>資料與功能限制</summary>訂單、盤型材料表、庫存與產線全是範例資料。估料、報價、留料、排程、警示與查詢回答都是固定規則試算，不是正式 AI，也沒有接任何 AI 或雲端服務。
  沒有登入、沒有雲端儲存，資料只在本分頁。每種盤型各有獨立材料表，材料表上每個料都追蹤留料與領退，所有工單共用庫房、依接單先後留料，缺任何一項都不排程。每張工單專屬一線並獨立排程，沒有跨單最佳化。</details></section>
  <p class="fine noprint">範例資料 · 排程採規則試算 · 未使用 AI</p>`
}

const views={home,order,scan:scanView,voice:voiceView,import:importView,sheet:sheetView}
function render(){
  stopCamera()
  const tab=view==='order'?'home':view==='sheet'?'scan':view
  main.className=view==='home'?'wide':''
  main.innerHTML=''+html`<header class="noprint">盤務所 <small class="signature">${brand}</small>${btn('重設',true)}</header>
  <aside class="noprint">勿填真資料 · 無真實下單或寄送<br>僅存本分頁，重整、離頁或關閉即清除</aside>
  <nav class="tabs noprint">${tabs.map(([v,name])=>html`<button data-view="${v}" class="${v===tab?'':'alt'}" ${v===tab?'aria-current=page':''}>${name}</button>`)}</nav>
  ${views[view]()}${footer()}`
  if(view==='order'&&find(f,current).accepted)board(find(f,current))
}
function go(next){
  globalThis.speechSynthesis?.cancel()
  view=next
  render()
  scrollTo(0,0)
}

const actions={
  open(b){current=b.dataset.id;pick=null;go('order')},
  'new-order'(b){
    try{current=addOrder(f,b.dataset.type,1).id}
    catch(err){return alert(err.message)}
    pick=null
    go('order')
  },
  'save-type'(){
    const group=groupOf()
    const code=main.querySelector('#import input[name=typecode]').value.normalize('NFKC').trim().toUpperCase()
    const name=main.querySelector('#import input[name=typename]').value
    const old=f.types.find(t=>t.code===code)
    if(old&&!confirm(`盤型 ${code}（${old.name}）已存在，要用這份材料表更新它嗎？未接單的工單須重新工程確認，已接單的沿用原版。`))return
    data.errors=[]
    try{
      const t=saveType(f,{code,name,items:group.items,stock:data.stock?.items})
      data.saved=t.code
      data.notice=`已${old?'更新':'新增'}盤型 ${t.code}（${t.name}，${t.lines.length} 項，第 ${t.revision} 版）。可以用它開估料單。`
    }catch(err){data.errors=['存成盤型失敗：'+err.message]}
    render()
  },
  'scan-order'(){scan.order=current;scan.part=null;scan.note='';go('scan')},
  camera:startCamera,
  'camera-off'(){stopCamera();status('#scan-status','相機已關閉。可以手動輸入料號。')},
  lookup(){handleCode(main.querySelector('#scan input[name=code]').value)},
  move(b){
    const kind=b.textContent,input=main.querySelector('#scan input[name=qty]').value.trim()
    try{
      const code=scan.part.code
      const s=move(f,scan.order,code,kind,/^\d+(\.\d)?$/.test(input)?Number(input):NaN)
      scan.note=`工單 ${s.id} ${kind} ${scan.part.name} ${Number(input)} ${scan.part.unit} 完成。待領 ${num(stock(s,code).pending)}，已領 ${num(lineOf(s,code).issued)}。`
      scan.tone='ok'
    }catch(err){
      scan.note=`${kind}失敗：${err.message}`
      scan.tone='bad'
    }
    paintScan()
  },
  ask(){ask(main.querySelector('#voice input[name=q]').value)},
  example(b){
    main.querySelector('#voice input[name=q]').value=b.textContent
    ask(b.textContent)
  },
  speak(){speak(talk.log[0]?.a)},
  hush(){globalThis.speechSynthesis?.cancel()},
  trial(){
    const input=main.querySelector('#import input[name=panels]').value.trim()
    data.panels=/^\d+$/.test(input)?Number(input):input
    data.errors=[]
    data.notice=''
    runTrial()
    if(data.errors.length)data.errors=['試算失敗：'+data.errors[0]]
    render()
  },
  'clear-import'(){
    if(!confirm('清除這次匯入的 BOM 與庫存表？'))return
    data=emptyImport()
    render()
  },
  print(){print()}
}

main.onclick=e=>{
  const b=e.target.closest('button')
  if(!b||b.disabled)return
  if(b.dataset.view)return go(b.dataset.view)
  if(b.dataset.act)return actions[b.dataset.act](b)
  const action=b.textContent
  if(action==='重設'){
    if(!confirm('清除本頁全部異動並恢復範例資料？'))return
    blank()
    render()
    return scrollTo(0,0)
  }
  if(view!=='order')return
  const s=find(f,current)
  if(action==='客戶報價單'){
    const saved=[...main.childNodes]
    invoice(customer(s.versions.at(-1)),s)
    main.querySelector('button').onclick=event=>{
      event.stopPropagation()
      main.replaceChildren(...saved)
    }
    return
  }
  if(action==='列印或存 PDF')return print()
  const input=main.querySelector('#order input')?.value
  const qty=/^\d+(\.\d)?$/.test(input)?Number(input):NaN
  // 庫房四個動作作用在選定的料；主料沿用原本的數量寫法
  const picked=['登記已訂','到貨補留','領料','退料'].includes(action)&&pick&&pick!==primaryOf(s)
  try{act(f,current,action,picked?{code:pick,qty}:qty)}
  catch(err){return alert(err.message)}
  // 這個料補齊後，自動跳到下一個還缺的料
  const now=find(f,current)
  if(action==='到貨補留'&&pick&&!stock(now,pick)?.shortage&&lacks(now).length)pick=lacks(now)[0].code
  render()
  scrollTo(0,0)
}
main.oninput=e=>{
  if(view!=='order'||find(f,current).accepted||!e.target.closest('#order'))return
  main.querySelectorAll('#order button').forEach(b=>{
    b.disabled=b.textContent!=='估料'&&!b.dataset.view
  })
}
main.onchange=e=>{
  const {name,value}=e.target
  if(name==='files'&&e.target.files.length)importFiles([...e.target.files])
  if(name==='order'){
    scan.order=value
    scan.note=''
    paintScan()
  }
  if(name==='source')talk.source=value
  if(name==='pick'){pick=value;render()}
  if(name==='group'){data.group=value;data.saved=null;runTrial();render()}
  if(name==='auto')talk.auto=e.target.checked
}
main.onkeydown=e=>{
  if(e.key!=='Enter'||e.isComposing)return
  if(e.target.name==='q')actions.ask()
  if(e.target.name==='code')actions.lookup()
}
function reset(){blank();render()}
addEventListener('pagehide',reset)
addEventListener('pageshow',e=>{if(e.persisted)reset()})
blank()
render()
