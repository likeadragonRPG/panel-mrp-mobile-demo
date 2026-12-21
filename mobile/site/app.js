import {board} from './board.js'
import {brand,estimate,stock,customer,preview,catalog} from './ledger.js'
import {create,act,find,overview,parts,resolve,move,terminal} from './factory.js'
import {answer,examples} from './voice.js'
import {svg,decodeImage} from './barcode.js'
import {readFile,trial,maxBytes,limitErrors} from './importer.js'

const main=document.querySelector('main')
const money=n=>n.toLocaleString('zh-TW')
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>'&#'+ch.charCodeAt(0)+';')
const btn=(name,alt=false)=>`<button class="${alt?'alt':''}">${name}</button>`
const pair=(k,v)=>`<div class="pair"><span>${k}</span><b>${v}</b></div>`
const metrics=data=>`<div class="metrics">${Object.entries(data).map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join('')}</div>`
const hero=(label,total)=>`<article>${label}<h1>NT$ ${money(total)}</h1></article>`
const tabs=[['home','總覽'],['scan','掃碼領料'],['voice','打字查詢'],['import','匯入試算']]

let f,view,current,scan,talk,data,camera=null
function blank(){
  stopCamera()
  globalThis.speechSynthesis?.cancel()
  f=create()
  view='home'
  current='01'
  scan={order:null,part:null,note:'',tone:''}
  talk={log:[],source:'demo',auto:true}
  data={bom:null,stock:null,errors:[],notice:'',panels:10,result:null}
}

// ── 總覽 ──
function home(){
  const o=overview(f)
  const tile=(k,v,hot)=>`<div class="${hot?'hot':''}">${k}<strong>${v}</strong></div>`
  const card=x=>`<div class="order ${x.late||x.shortage&&x.accepted?'bad':x.shortage?'warn':''}">
    <div class="pair"><b>工單 ${x.id}</b><span class="tag">${x.stage}</span></div>
    <p>${x.customer}｜${x.product}<br>控制盤 A · ${x.panels} 盤 · ${x.line}</p>
    <p>承諾 D${x.due}　${x.finish?`預計 D${x.finish} · ${x.late?'晚 '+x.late+' 天':'準時'}`:'尚未排程'}</p>
    <p class="${x.shortage?'lack':''}">${x.shortage?`端子缺 ${x.shortage} 個`:x.accepted?`端子齊料 · 待領 ${x.pending}`:'端子不缺'}</p>
    <button data-act="open" data-id="${x.id}">開啟工單 ${x.id}</button></div>`
  const days=Array.from({length:o.horizon},(_,i)=>`<th>D${i+1}</th>`).join('')
  const line=x=>`<tr><th>${x.name}<br><small>工單 ${x.id}</small></th>${x.idle?`<td colspan="${o.horizon+1}">${x.idle}</td>`:
    x.days.map(n=>`<td class="${n>50?'full':n?'half':''}">${n?n+'%':'·'}</td>`).join('')+`<td>${x.load}%</td>`}</tr>`
  return `<section><small>全廠總覽 · ${o.orders.length} 張訂單</small><h2>今日概況</h2>
    <div class="metrics kpi">${tile('訂單',o.orders.length+' 張')}${tile('缺料',o.short+' 張',o.short)}${tile('晚交',o.late+' 張',o.late)}
    ${tile('端子在庫',o.pool.hand)}${tile('已留',o.pool.reserved)}${tile('未留可用',o.pool.free)}</div></section>
  <section><h2>警示（${o.alerts.length}）</h2>${o.alerts.length?`<ul class="alerts">${o.alerts.map(a=>
    `<li class="${a.level}"><b>${a.kind}</b>${a.text}</li>`).join('')}</ul>`:'目前沒有警示。'}</section>
  <div class="cards">${o.orders.map(card).join('')}</div>
  <section><h2>產線負荷</h2><div class="gridscroll"><table class="grid"><tr><th>產線</th>${days}<th>平均</th></tr>
    ${o.lines.map(line).join('')}</table></div>
    <small>負荷＝當日排入工時 ÷ 兩站各 8 小時。每張工單專屬一線、獨立試算，沒有跨單排程。</small></section>
  <section><details><summary>料件庫存（${catalog.length} 項）</summary><div class="gridscroll"><table class="grid">
    <tr><th>料號</th><th>品名</th><th>可用</th><th>在途</th></tr>
    ${parts(f).map(p=>`<tr><th>${p.code}</th><td>${p.name}</td><td>${p.free} ${p.unit}</td><td>${p.incoming} ${p.unit}</td></tr>`).join('')}
    </table></div>只有端子台追蹤留料與領退，四張工單共用同一批，依接單先後留料。其餘是估料用的固定範例資料。</details></section>`
}

// ── 單張工單：估料、鎖價、庫房、排程 ──
function invoice({panels,unit,shipping,subtotal,tax,total},s){
  main.innerHTML=`<header>盤務所 <small class="signature">${brand}</small></header>
  <section><small>QUOTATION　·　TWD · 試算，非正式報價</small><h2>客戶報價單</h2>${s.customer}｜${s.product}
  <p>標準控制盤 A</p>${pair(panels+' 台 × '+money(unit),money(panels*unit))}
  ${pair('包裝與運送 × 1',money(shipping))}
  ${pair('未稅小計',money(subtotal))}${pair('營業稅 5%',money(tax))}
  ${hero('含稅合計',total)}<p>有效期 30 天，規格變更另行報價。</p></section>
  <nav>${btn('返回',true)}${btn('列印或存 PDF')}</nav>`
  scrollTo(0,0)
}
function warehouse(s){
  const t=stock(s)
  return `<article>工單 ${s.id}　／　端子台 TB-25<h1>待領 ${t.pending} 個</h1>已領 ${s.issued}　·　需求 ${s.panels*s.per}</article>
  <section>${metrics({在庫:t.hand,他單留:t.hand-t.available,本單留:t.reserved,已訂未到:s.ordered,缺料:t.shortage,建議訂:t.buy})}
  <p>登記已訂 → 到貨補留 → 領料或退料</p>
  <label>數量（個）<input inputmode="numeric" value="${t.buy||s.ordered||t.reserved||s.issued}"></label>
  <nav>${['登記已訂','到貨補留','領料','退料'].map(x=>btn(x)).join('')}</nav>
  <nav><button class="alt" data-act="scan-order">改用條碼領退料</button></nav></section>`
}
function plan(s,q){
  const c=estimate(s),t=stock(s)
  return `<article>控制盤 A · ${s.panels} 盤 · 4 模組/盤
  <h1>端子缺 ${t.shortage} 個</h1>每盤 ${s.per} 個　×　${s.panels} 盤　＝　${t.pending} 個</article>
  <section>${metrics({在庫:t.hand,他單留:t.hand-t.available,可用:t.available,總需:t.pending,缺料:t.shortage,建議訂:t.buy})}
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
function order(){
  const s=find(f,current),q=s.versions.at(-1)
  return `<div id="order"><nav><button class="alt" data-view="home">← 返回總覽</button></nav>
  <section><small>工單 ${s.id} · ${s.line}</small><h2>${s.customer}｜${s.product}</h2>
  01 估料　→　02 鎖價接單　→　03 庫房　→　04 排程</section>
  ${s.accepted?warehouse(s)+'<section id="schedule"></section>':''}
  ${q?`<section>V${s.versions.length} 已鎖價 · NT$ ${money(q.total)}
  <nav>${btn('客戶報價單',true)}${s.accepted?'':btn('接單轉工單')}</nav></section>`:''}
  ${s.accepted?'':plan(s,q)}</div>`
}

// ── 條碼領退料 ──
function scanView(){
  const ready=f.orders.filter(s=>s.accepted)
  if(!find(f,scan.order)?.accepted)scan.order=ready[0]?.id??null
  return `<section id="scan"><small>條碼領退料 · 只追蹤端子台</small><h2>掃碼領料／退料</h2>
  <label>工單<select name="order">${f.orders.map(s=>`<option value="${s.id}" ${s.accepted?'':'disabled'}
    ${s.id===scan.order?'selected':''}>工單 ${s.id} · ${s.accepted?s.customer:'未接單'}</option>`).join('')}</select></label>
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
  if(p===terminal&&s){
    const t=stock(s)
    card=`<div class="found"><b>${p.name} ${p.code}</b>　工單 ${s.id}
    ${metrics({在庫:t.hand,本單留:t.reserved,待領:t.pending,已領:s.issued})}</div>
    <label>數量（個）<input name="qty" inputmode="numeric" value="${t.reserved||s.issued||''}"></label>
    <nav><button data-act="move">領料</button><button data-act="move">退料</button></nav>`
  }else if(p===terminal)card=`<div class="found"><b>${p.name} ${p.code}</b>　沒有已接單的工單可領退料。</div>`
  else if(p){
    const x=parts(f).find(x=>x.code===p.code)
    card=`<div class="found"><b>${p.name} ${p.code}</b>　可用 ${x.free} ${x.unit} · 在途 ${x.incoming} ${x.unit}<br>
    這個料目前只供查詢。領退料只追蹤端子台 TB-25。</div>`
  }
  return (scan.note?`<p class="note ${scan.tone}" role="alert">${esc(scan.note)}</p>`:'')+card
}
function paintScan(){
  const box=main.querySelector('#scan-info')
  if(!box)return
  box.innerHTML=scanInfo()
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
const voiceLog=()=>talk.log.map(x=>`<div class="qa"><b>問</b>${esc(x.q)}<br><b>答</b>${esc(x.a).replace(/\n/g,'<br>')}</div>`).join('')||
  '<div class="qa">還沒有查詢。</div>'
function voiceView(){
  const tts='speechSynthesis' in globalThis
  if(!data.result)talk.source='demo'
  return `<section id="voice"><small>打字查庫存 · 規則比對，未使用 AI</small><h2>打字查庫存（可朗讀回答）</h2>
  ${data.result?`<label>查詢範圍<select name="source"><option value="demo">範例資料</option>
    <option value="import" ${talk.source==='import'?'selected':''}>匯入資料（${data.result.rows.length} 項）</option></select></label>`:''}
  <label class="stack">問題<input name="q" enterkeyhint="search" autocomplete="off" placeholder="例如：端子還剩多少"></label>
  <nav><button data-act="ask">查詢</button></nav>
  <p id="voice-status" role="status">輸入問題後按「查詢」，或點下面的範例。</p>
  <div class="chips">${examples.map(x=>`<button class="alt" data-act="example">${x}</button>`).join('')}</div>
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
  if(box)box.innerHTML=voiceLog()
  if(talk.auto)speak(a)
}
// ── 匯入 BOM 與庫存表 ──
function runTrial(){
  data.result=null
  if(!data.bom)return
  try{data.result=trial(data.bom.items,data.stock?.items,data.panels)}
  catch(err){data.errors=[err.message]}
}
function importView(){
  const loaded=(t,label)=>pair(label,t?`已載入 ${t.items.length} 項<br><small>${esc(t.file)}</small>`:'尚未匯入')
  const r=data.result
  const n=v=>Number.isInteger(v)?v:v.toFixed(1)
  return `<section id="import"><small>匯入試算 · 規則試算</small><h2>匯入 BOM 與庫存表</h2>
  <p>檔案只在這台裝置的瀏覽器裡解析，不上傳、不連外。資料只放在本分頁的記憶體，重整、離頁或按重設就清除。</p>
  <label class="stack">選擇 Excel（.xlsx）或 CSV，可一次選多個
  <input type="file" name="files" multiple accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
  <p>範本（內容為範例資料）：<br><a download href="./templates/panel-template.xlsx">Excel 範本（BOM＋庫存兩個工作表）</a><br>
  <a download href="./templates/bom-template.csv">BOM CSV 範本</a>　<a download href="./templates/stock-template.csv">庫存 CSV 範本</a></p>
  ${loaded(data.bom,'BOM')}${loaded(data.stock,'庫存表')}
  ${data.errors.length?`<div class="errors" role="alert"><b>匯入失敗，原有資料沒有更動（${data.errors.length} 項問題）</b>
    <ol>${data.errors.slice(0,20).map(x=>`<li>${esc(x)}</li>`).join('')}</ol>
    ${data.errors.length>20?`另有 ${data.errors.length-20} 項，請先修正上面的再匯入。`:''}</div>`:''}
  ${data.notice?`<p class="note ok" role="status">${esc(data.notice)}</p>`:''}
  ${data.bom?`<label>盤數<input name="panels" inputmode="numeric" value="${esc(data.panels)}"></label>
  <nav><button data-act="trial">試算</button><button class="alt" data-act="clear-import">清除匯入資料</button></nav>`:
    data.stock?'<p>再匯入 BOM 就能試算。</p>':''}
  <details><summary>欄位說明</summary>BOM 必填「料號、每盤用量」，選填「品名、單位、損耗率%、單價」。
  庫存表必填「料號、在庫」，選填「品名、單位、已留、在途、安全庫存、包裝量」。第一列是標題，欄位順序不限。
  數字不可為負，損耗率可寫 5 或 5%。檔案上限 5 MB、2000 列資料、256 欄，單格 2000 字。Excel 只讀儲存格的值，不重算公式。</details></section>
  ${r?`<section id="result"><small>匯入資料試算 · ${r.panels} 盤</small><h2>${r.short?`缺 ${r.short} 項料`:'材料都夠'}</h2>
  ${r.warnings.length?`<aside>${r.warnings.slice(0,5).map(esc).join('<br>')}${r.missing>5?`<br>另有 ${r.missing-5} 項`:''}</aside>`:''}
  <div class="gridscroll"><table class="grid"><tr><th>料號／品名</th><th>需求</th><th>可用</th><th>在途</th><th>缺料</th><th>建議訂</th></tr>
  ${r.rows.map(x=>`<tr class="${x.shortage?'lackrow':''}"><th>${esc(x.code)}<br><small>${esc(x.name)}</small></th><td>${n(x.demand)} ${esc(x.unit)}</td>
    <td>${n(x.free)}</td><td>${n(x.incoming)}</td><td>${x.shortage?n(x.shortage):'·'}</td><td>${x.buy?n(x.buy):'·'}</td></tr>`).join('')}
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
    data.notice=`已匯入 ${tables.map(t=>`${t.label} ${t.items.length} 項`).join('、')}。`
    runTrial()
  }
  if(view==='import')render()
}

// ── 範例條碼表 ──
function sheetView(){
  const code=(text,label)=>`<figure>${svg(text)}<figcaption><b>${text}</b>　${label}</figcaption></figure>`
  return `<section id="sheet"><small>範例條碼表 · Code 128 · 範例資料</small><h2>範例條碼</h2>
  <p class="noprint">用另一支手機開「掃碼領料」來掃這一頁，或印出來使用。先掃工單，再掃料號。</p>
  <nav><button data-act="print">列印條碼表</button><button class="alt" data-view="scan">返回掃碼</button></nav>
  <h3>工單</h3><div class="codes">${f.orders.map(s=>code('WO-'+s.id,`工單 ${s.id} ${s.customer}`)).join('')}</div>
  <h3>料號</h3><div class="codes">${catalog.map(p=>code(p.code,p.name)).join('')}</div></section>`
}

function footer(){
  const history=view==='order'?find(f,current).history:f.orders.flatMap(s=>s.history.map(h=>`工單 ${s.id}｜${h}`))
  return `<section class="noprint"><details><summary>異動紀錄（${history.length}）</summary>${history.join('<br>')||'尚無異動'}</details>
  <details><summary>CSV 範例資料預覽</summary>缺欄及空白保留原值，明確零更新。<pre>${preview('單位成本,安全庫存\n,0')}</pre></details>
  <details><summary>iPhone 加入主畫面</summary>Safari 開啟網址 → 分享（或先點頁面選單、更多）→ 往下選加入主畫面 → 若有「打開為網頁 App」請開啟 → 加入。需連線載入。</details>
  <details><summary>資料與功能限制</summary>四張訂單、庫存與產線全是範例資料。估料、報價、留料、排程、警示與查詢回答都是固定規則試算，未串接 AI 或雲端服務。
  沒有登入、沒有雲端儲存，資料只在本分頁。只有端子台追蹤留料與領退，其餘材料假設另備齊。每張工單專屬一線並獨立排程，沒有跨單最佳化。</details></section>
  <p class="fine noprint">範例資料 · 排程採規則試算，未使用 AI</p>`
}

const views={home,order,scan:scanView,voice:voiceView,import:importView,sheet:sheetView}
function render(){
  stopCamera()
  const tab=view==='order'?'home':view==='sheet'?'scan':view
  main.className=view==='home'?'wide':''
  main.innerHTML=`<header class="noprint">盤務所 <small class="signature">${brand}</small>${btn('重設',true)}</header>
  <aside class="noprint">勿填真資料 · 無真實下單或寄送<br>僅存本分頁，重整、離頁或關閉即清除</aside>
  <nav class="tabs noprint">${tabs.map(([v,name])=>`<button data-view="${v}" class="${v===tab?'':'alt'}" ${v===tab?'aria-current="page"':''}>${name}</button>`).join('')}</nav>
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
  open(b){current=b.dataset.id;go('order')},
  'scan-order'(){scan.order=current;scan.part=null;scan.note='';go('scan')},
  camera:startCamera,
  'camera-off'(){stopCamera();status('#scan-status','相機已關閉。可以手動輸入料號。')},
  lookup(){handleCode(main.querySelector('#scan input[name=code]').value)},
  move(b){
    const kind=b.textContent,input=main.querySelector('#scan input[name=qty]').value.trim()
    try{
      const s=move(f,scan.order,scan.part.code,kind,/^\d+$/.test(input)?Number(input):NaN)
      scan.note=`工單 ${s.id} ${kind} ${Number(input)} 個完成。待領 ${stock(s).pending}，已領 ${s.issued}。`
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
    data={bom:null,stock:null,errors:[],notice:'',panels:10,result:null}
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
  try{act(f,current,action,/^\d+$/.test(input)?Number(input):NaN)}
  catch(err){return alert(err.message)}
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
