import {esc} from "./html.js"
import {schedule,fresh} from './schedule.js'
import {stock,bomOf,lacks,primaryInfo,primaryOf,needOf} from './ledger.js'

const delay=n=>n?'晚 '+n+' 天':'準時'
const action=(name,alt=false,disabled=false)=>`<button class="${alt?'alt':''}" ${disabled?'disabled':''}>${name}</button>`

function timeline(plan){
  const days=Array.from({length:Math.max(plan.finish,plan.rushFinish)},(_,i)=>i+1)
  const rows=[`<tr><th>工作日</th>${days.map(d=>`<th>D${d}</th>`).join('')}</tr>`]
  for(const line of ['主線','備援']){
    for(const skill of ['組裝','測試']){
      const slots=new Map(plan.steps.filter(x=>x.line===line&&x.skill===skill).map(x=>[x.day,x]))
      if(!slots.size)continue
      rows.push(`<tr><th>${line} · ${skill}</th>${days.map(day=>{
        const x=slots.get(day)
        return x?`<td class="${x.isRush?'hot':'lot'}">${x.isRush?'急':'原'}${x.count}</td>`:'<td>·</td>'
      }).join('')}</tr>`)
    }
  }
  return `<div class="gridscroll"><table>${rows.join('')}</table></div>
    <small>原＝本工單　急＝急單　數字為盤數</small>`
}

function settings(o){
  const select=(key,title,values)=>`<label>${title}<select name="${key}" ${o.applied?'disabled':''}>
    ${values.map(([v,label])=>`<option value="${v}" ${o[key]===v?'selected':''}>${label}</option>`).join('')}
    </select></label>`
  return `<details><summary>調整交期與人力</summary>
    ${o.applied?'請先復原再調整。':'變更後須重新試算急單。'}
    ${select('due','原單承諾',[[2,'D2'],[3,'D3'],[4,'D4']])}
    ${select('hours','主線測試',[[8,'每天 8 小時'],[4,'每天 4 小時']])}
    ${select('absent','主線測試員',[[false,'正常'],[true,'D2 缺班']])}
    ${select('noBackup','備援測試員',[[false,'可出勤'],[true,'無合格人員']])}
    </details>`
}

function comparison(name,p){
  return p.error?esc(p.error):`${name}｜原 D${p.finish} ${delay(p.late)}、急 D${p.rushFinish} ${delay(p.rushLate)}`
}

export function board(s){
  const root=document.querySelector('#schedule')
  const o=s.simulation??=fresh()
  const id=s.id??'01'
  function draw(){
    const {urgent,kits,backup,trial,applied,due,hours,absent,noBackup}=o
    const base=schedule(s,{...o,urgent:false})
    const show=trial||applied
    const mainPlan=show?schedule(s,{...o,backup:false}):null
    const spare=show?schedule(s,{...o,backup:true}):null
    const plan=show?(backup?spare:mainPlan):base
    const error=base.error||(urgent&&!kits?'急單缺 5 套專料，未到貨無法插單。':plan.error)
    const summary=show&&!plan.error?comparison(backup?'備援':'主線',plan):''
    root.innerHTML=`
      <small>04　／　${applied?'已套用':trial?'試算中 · 尚未套用':'原排程'}</small>
      <h2>排程模擬</h2>
      ${error?`<aside>暫停排入｜${esc(error)}</aside>`:''}
      ${plan.error?'':`
      <div class="due ${plan.late?'warn':''}">工單 ${id} · ${s.panels} 盤　承諾 D${due}
      <strong>原 D${base.finish} → D${plan.finish}　${delay(plan.late)}</strong>
      ${show?backup?'急單走獨立備援線，主線不變。':`急單先用主線，原單順延 ${plan.finish-base.finish} 天。`:''}
      ${base.late?`原排程已晚 ${base.late} 天，現有班次趕不上交期。`:''}
      ${hours===4?'主線測試半班，每批最多 2 盤。':''}
      ${absent?'主線 D2 無人測試。':''}</div>
      ${urgent?`<p>急單 · 5 盤　承諾 D2　${show?'新排 D'+plan.rushFinish+' '+delay(plan.rushLate):'尚未排入'}</p>`:''}
      ${timeline(plan)}
      ${urgent||kits?`<p>急單專料 · 獨立套件　到貨 ${kits}／5 套 · ${applied?'已占用 5 套':'未占用'}</p>`:''}
      <nav>${applied?action('復原'):!urgent?action('插入急單'):!kits?action('套料到貨')+action('取消插單',true):
        action(backup?'改用主線':'加開備援線',true,noBackup)+action('重新試算')+
        (trial?action('主管確認套用'):'')+action('取消插單',true)}</nav>
      ${urgent&&kits?`<p>選擇 · ${backup?'備援線另需兩人兩站':'共用主線'}<br>
      ${show?comparison('主線',mainPlan)+'<br>'+comparison('備援',spare):'請重新試算。'}
      ${show&&(plan.late||plan.rushLate)?'<br>有晚交，請調整人力或協調交期。':''}</p>`:''}`}
      ${noBackup?'<aside>備援缺合格測試員，僅可用主線。</aside>':''}
      ${settings(o)}
      <p>原單${esc(primaryInfo(s).name)}需求 ${needOf(s,primaryOf(s))} ＝ 已領 ${s.issued} ＋ 本單留 ${stock(s).reserved} ＋ 缺 ${stock(s).shortage}。他單留 ${stock(s).hand-stock(s).available} 不動用。材料表（${esc(bomOf(s).name)}）共 ${bomOf(s).lines.length} 項，${lacks(s).length?'缺 '+lacks(s).length+' 項':'全部齊料'}。</p>
      <details><summary>班次與備料假設</summary>每線組裝、測試各一名專員一站，每日一班預設 8 小時，每站每盤 ${bomOf(s).minutes??96} 分鐘（依盤型）。每批按較短班次取整，上限 5 盤，每站每日一批，隔工作日起可測。D1 起算。原單核對材料表上全部料件，缺任何一項都不排。急單一盤一套含端子，獨立於庫房。庫房交易保留到貨與已套用方案，未確認請重新試算。</details>
      <p>純範例模擬庫存 · 規則試算<br>未使用 AI。條碼用瀏覽器內建或站內解碼，查詢為規則比對</p>`
    root.onclick=e=>{
      if(e.target.tagName!=='BUTTON'||!root.contains(e.target)||e.target.disabled)return
      e.stopPropagation()
      switch(e.target.textContent){
        case '插入急單': o.urgent=true;break
        case '套料到貨': o.kits=5;break
        case '加開備援線': o.backup=true;break
        case '改用主線': o.backup=false;break
        case '重新試算':
          o.trial=true
          draw();return
        case '主管確認套用':
          if(!trial||applied||error||!confirm(`${summary}。原單原定 D${base.finish}，將占用急單專料 5 套。確認套用？`))return
          o.applied=true;break
        case '復原':
        case '取消插單': o.urgent=o.backup=o.applied=false;break
        default:return
      }
      o.trial=false
      draw()
    }
  }
  root.onchange=e=>{
    if(o.applied||e.target.tagName!=='SELECT')return
    const {name,value}=e.target
    o[name]=['due','hours'].includes(name)?Number(value):value==='true'
    if(o.noBackup)o.backup=false
    o.trial=false
    draw()
    root.querySelector('details').open=true
  }
  draw()
}
