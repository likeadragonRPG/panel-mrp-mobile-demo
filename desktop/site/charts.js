// 自寫 SVG 圖表，不用外部函式庫或 CDN。每張圖旁都另有表格可對數字。
import {esc} from './ui.js'
export const COLOR={blue:'#2a78d6',orange:'#eb6834',aqua:'#1baf7a',muted:'#c9d3d1',critical:'#c8362f'}

const key=color=>`<svg class="key" width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="2" fill="${color}"/></svg>`
const legend=series=>series.length<2?'':`<div class="legend">${series.map(s=>
  `<span>${key(s.color)}${esc(s.name)}</span>`).join('')}</div>`
function niceMax(v){
  if(!(v>0))return 1
  const p=10**Math.floor(Math.log10(v))
  return [1,2,2.5,5,10].map(m=>m*p).find(m=>m>=v)
}
// 上緣圓角、底部貼齊基線
function bar(x,y,w,h,color,title,top=true){
  if(h<=0)return ''
  const r=top?Math.min(4,w/2,h):0
  return `<path d="M${x},${y+h}V${y+r}Q${x},${y} ${x+r},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h}Z" fill="${color}"><title>${esc(title)}</title></path>`
}
// 直條圖：series 多於一組時並排；stacked 時疊加。同一張圖只用一個刻度。
export function columns({categories,series,stacked=false,unit='',max,format=v=>v,topLabel,label='圖表'}){
  const W=560,H=230,L=44,R=10,T=20,B=30,pw=W-L-R,ph=H-T-B
  const totals=categories.map((_,i)=>stacked?series.reduce((n,s)=>n+(s.values[i]||0),0):Math.max(...series.map(s=>s.values[i]||0)))
  const top=max??niceMax(Math.max(...totals,0))
  const y=v=>T+ph-v/top*ph
  const band=pw/Math.max(1,categories.length),gw=Math.min(band*.68,stacked?46:series.length*34)
  const ticks=[0,.25,.5,.75,1].map(t=>t*top)
  let marks=''
  categories.forEach((c,i)=>{
    const x0=L+band*i+(band-gw)/2
    if(stacked){
      let acc=0
      const last=series.findLast(s=>s.values[i]>0)
      for(const s of series){
        const v=s.values[i]||0
        if(!v)continue
        const h=v/top*ph,gap=acc?2:0
        marks+=bar(x0,y(acc+v),gw,Math.max(1,h-gap),s.color,`${c}｜${s.name} ${format(v)}${unit}`,s===last)
        acc+=v
      }
    }else series.forEach((s,k)=>{
      const v=s.values[i]
      if(v==null)return
      const w=gw/series.length-2
      marks+=bar(x0+k*(w+2),y(v),w,v/top*ph,s.color,`${c}｜${s.name} ${format(v)}${unit}`)
      if(series.length===1)marks+=`<text class="val" x="${x0+w/2}" y="${y(v)-5}" text-anchor="middle">${format(v)}</text>`
    })
    if(topLabel)marks+=`<text class="val" x="${L+band*i+band/2}" y="${y(totals[i])-5}" text-anchor="middle">${esc(topLabel(i))}</text>`
    marks+=`<text class="axis" x="${L+band*i+band/2}" y="${H-10}" text-anchor="middle">${esc(c)}</text>`
  })
  const grid=ticks.map(t=>`<line class="grid" x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis" x="${L-6}" y="${y(t)+4}" text-anchor="end">${format(t)}</text>`).join('')
  return `<figure class="chart">${legend(series)}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    ${grid}${marks}<line class="base" x1="${L}" x2="${W-R}" y1="${y(0)}" y2="${y(0)}"/></svg></figure>`
}
// 橫條圖：單一數列，數值標在條尾。
export function rows({items,color=COLOR.blue,unit='',format=v=>v,label='圖表'}){
  const W=560,L=96,R=64,rh=26,H=items.length*rh+8
  const top=niceMax(Math.max(...items.map(x=>x.value||0),0))
  const out=items.map((x,i)=>{
    const y=4+i*rh,w=(x.value||0)/top*(W-L-R)
    return `<text class="axis" x="${L-8}" y="${y+16}" text-anchor="end">${esc(x.label)}</text>
      ${x.value==null?`<text class="axis" x="${L}" y="${y+16}">${esc(x.note||'無資料')}</text>`:
      `<rect x="${L}" y="${y+4}" width="${Math.max(1,w)}" height="${rh-10}" rx="3" fill="${x.color||color}"><title>${esc(x.label)} ${format(x.value)}${unit}</title></rect>
      <text class="val" x="${L+w+6}" y="${y+16}">${format(x.value)}${unit}</text>`}`
  }).join('')
  return `<figure class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${out}</svg></figure>`
}
// 百分比疊橫條：各列單位不同時，用占比比較。
export function shares({items,series,label='圖表'}){
  const W=560,L=96,R=110,rh=26,H=items.length*rh+8,pw=W-L-R
  const out=items.map((x,i)=>{
    const y=4+i*rh,total=x.parts.reduce((n,v)=>n+v,0)
    let acc=0,segs=''
    if(total>0)x.parts.forEach((v,k)=>{
      if(!v)return
      const w=v/total*pw
      segs+=`<rect x="${L+acc+(acc?2:0)}" y="${y+4}" width="${Math.max(1,w-(acc?2:0))}" height="${rh-10}" rx="2" fill="${series[k].color}"><title>${esc(x.label)}｜${esc(series[k].name)} ${Math.round(v/total*100)}%</title></rect>`
      acc+=w
    })
    return `<text class="axis" x="${L-8}" y="${y+16}" text-anchor="end">${esc(x.label)}</text>
      ${total>0?segs:`<rect x="${L}" y="${y+4}" width="${pw}" height="${rh-10}" rx="2" fill="#eef2f1"/>`}
      <text class="val" x="${L+pw+8}" y="${y+16}">${esc(x.note||'')}</text>`
  }).join('')
  return `<figure class="chart">${legend(series)}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${out}</svg></figure>`
}
// 甘特圖：一列一張工單，橫軸為工作日。到期日畫記號，晚交另以文字標示。
export function gantt({items,days,label='排程甘特圖'}){
  const L=178,cw=Math.max(64,Math.min(96,Math.floor(900/Math.max(1,days.length)))),rh=34,T=34
  const W=L+cw*days.length+70,H=T+items.length*rh+6
  const x=d=>L+(d-1)*cw
  const head=days.map(d=>`<text class="axis" x="${x(d.day)+cw/2}" y="14" text-anchor="middle">D${d.day}</text>
    <text class="axis" x="${x(d.day)+cw/2}" y="28" text-anchor="middle">${esc(d.label)}</text>
    <line class="grid" x1="${x(d.day)}" x2="${x(d.day)}" y1="${T}" y2="${H}"/>`).join('')
  const body=items.map((it,i)=>{
    const y=T+i*rh,color=it.rush?COLOR.orange:COLOR.blue
    const due=Math.min(Math.max(it.dueDay,0),days.length)
    return `<text class="axis strong" x="8" y="${y+15}">${esc(it.orderId)}${it.rush?'　急':''}</text>
      <text class="axis" x="8" y="${y+29}">${esc(it.caption)}</text>
      <rect x="${x(it.start)+2}" y="${y+7}" width="${(it.finish-it.start+1)*cw-4}" height="${rh-14}" rx="4" fill="${color}"><title>${esc(it.title)}</title></rect>
      <text class="onbar" x="${x(it.start)+10}" y="${y+21}">${esc(it.inside)}</text>
      <path class="due" d="M${x(due+1)},${y+3}v${rh-6}"><title>交期 ${esc(it.dueLabel)}</title></path>
      <text class="${it.late?'late':'axis'}" x="${x(it.finish+1)+8}" y="${y+21}">${it.late?'▲ 晚 '+it.late+' 天':'準時'}</text>`
  }).join('')
  return `<figure class="chart gantt"><div class="legend"><span>${key(COLOR.blue)}一般工單</span>
    <span>${key(COLOR.orange)}急單優先</span><span><i class="duekey"></i>交期</span></div>
    <div class="scroll"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${head}${body}</svg></div></figure>`
}
