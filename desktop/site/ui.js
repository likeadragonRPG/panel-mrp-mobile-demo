// 畫面共用小工具。全部回傳字串，方便在 Node 直接測試。
const ESC={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>ESC[c])
export const money=n=>Math.round(n).toLocaleString('zh-TW')
export function qty(q){
  const v=q/10
  return v.toLocaleString('zh-TW',Number.isInteger(v)?{}:{minimumFractionDigits:1,maximumFractionDigits:1})
}
export const md=iso=>iso?iso.slice(5).replace('-','/'):'—'
const WEEK='日一二三四五六'
export const mdw=iso=>iso?`${md(iso)}（${WEEK[new Date(iso+'T00:00:00Z').getUTCDay()]}）`:'—'
export const pct=r=>r==null?'—':Math.round(r*100)+'%'
export const badge=(text,tone='')=>`<span class="badge ${tone}">${esc(text)}</span>`
const TONES={已完工:'done',已排程:'ok',待料:'bad',未排入:'warn',已報價:'info',估料中:''}
export const statusBadge=status=>badge(status,TONES[status]??'')
export const attrs=o=>Object.entries(o).filter(([,v])=>v!==undefined&&v!==false&&v!==null)
  .map(([k,v])=>v===true?k:`${k}="${esc(v)}"`).join(' ')
// HTML 屬性不分大小寫，dataset 需用連字號才能還原成 orderId
const kebab=k=>k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())
export const button=(label,action,data={},{alt=false,disabled=false,confirm}={})=>
  `<button type="button" class="${alt?'alt':''}" ${attrs({'data-act':action,'data-confirm':confirm,disabled,
    ...Object.fromEntries(Object.entries(data).map(([k,v])=>['data-'+kebab(k),v]))})}>${esc(label)}</button>`
// 欄位設定：[標題, 取值函式, 'num' 表示靠右]
export function table(columns,rows,{empty='目前沒有資料',cls='',rowAttr}={}){
  const head=columns.map(([h,,kind])=>`<th class="${kind||''}">${h}</th>`).join('')
  const body=rows.length?rows.map(r=>`<tr ${rowAttr?rowAttr(r):''}>${columns.map(([, get,kind])=>
    `<td class="${kind||''}">${get(r)}</td>`).join('')}</tr>`).join('')
    :`<tr><td class="empty" colspan="${columns.length}">${empty}</td></tr>`
  return `<div class="tablewrap"><table class="${cls}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
}
export const tiles=list=>`<div class="tiles">${list.map(([label,value,hint='',tone=''])=>
  `<div class="tile ${tone}"><span>${label}</span><strong>${value}</strong><small>${hint}</small></div>`).join('')}</div>`
export const card=(title,body,{note='',cls=''}={})=>
  `<section class="card ${cls}"><h2>${title}${note?`<small>${note}</small>`:''}</h2>${body}</section>`
export const tabs=(base,list,current)=>`<nav class="tabs">${list.map(([key,label])=>
  `<a href="${base}${key}" ${key===current?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`
