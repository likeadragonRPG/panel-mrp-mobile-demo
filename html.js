// 畫面字串一律用 html`…` 組：插進去的值預設全部跳脫（含引號，屬性值也安全），
// 只有 html`…` 自己的結果與 raw() 明確標記的片段才當成標記。匯入內容與使用者輸入因此不可能變成標籤。
class Markup{
  constructor(text){this.text=text}
  toString(){return this.text}
}
export const esc=v=>String(v??'').replace(/[&<>"'`]/g,ch=>'&#'+ch.charCodeAt(0)+';')
// 只給程式裡寫死、不含任何資料的片段用
export const raw=text=>new Markup(String(text))
const show=v=>v instanceof Markup?v.text:Array.isArray(v)?v.map(show).join(''):v===null||v===undefined||v===false?'':esc(v)
export function html(strings,...values){
  let out=strings[0]
  values.forEach((v,i)=>{out+=show(v)+strings[i+1]})
  return new Markup(out)
}
// 多段文字以 <br> 分隔，每段各自跳脫
export const lines=list=>list.map((text,i)=>html`${i?raw('<br>'):''}${text}`)
