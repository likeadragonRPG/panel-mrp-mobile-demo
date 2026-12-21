import {esc} from "./html.js"
// Code 128（B 字集）編碼與掃描線解碼。純 JS，不連外
const widths=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 '+
  '112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 '+
  '321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '+
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 '+
  '311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 '+
  '141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 '+
  '121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 '+
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232').split(' ')
  .map(p=>[...p].map(Number))
const startB=104,stop=[2,3,3,1,1,1,2],quiet=10

// 回傳黑白相間的模組寬度，由黑條開始
export function encode(text){
  const values=[...text].map(ch=>{
    const v=ch.charCodeAt(0)-32
    if(!(v>=0&&v<=94))throw Error('條碼只支援英數與常用符號')
    return v
  })
  if(!values.length)throw Error('條碼內容不可空白')
  const check=values.reduce((sum,v,i)=>sum+v*(i+1),startB)%103
  return [startB,...values,check].flatMap(v=>widths[v]).concat(stop)
}

// 內嵌 SVG。沒有行內樣式，符合本站 CSP
export function svg(text){
  let x=quiet,d=''
  encode(text).forEach((w,i)=>{
    if(i%2===0)d+=`M${x} 0h${w}v40h-${w}z`
    x+=w
  })
  return `<svg class="barcode" viewBox="0 0 ${x+quiet} 40" preserveAspectRatio="none" role="img" aria-label="條碼 ${esc(text)}"><path d="${d}"/></svg>`
}

function symbol(runs,at){
  let total=0
  for(let i=0;i<6;i++)total+=runs[at+i]
  let best=-1,low=Infinity
  for(let v=0;v<widths.length;v++){
    // 相鄰黑白相加不受黑條暈開影響，比重較高
    let error=0
    for(let i=0;i<6;i++){
      error+=Math.abs(runs[at+i]*11/total-widths[v][i])/3
      if(i<5)error+=Math.abs((runs[at+i]+runs[at+i+1])*11/total-widths[v][i]-widths[v][i+1])
    }
    if(error<low){low=error;best=v}
  }
  return low<2.2?{value:best,total}:null
}

function decodeRuns(runs){
  // runs[0] 為白底，奇數位為黑條。逐一嘗試起始碼，前面須有安靜區
  for(let at=1;at+13<=runs.length;at+=2){
    const first=symbol(runs,at)
    if(first?.value!==startB)continue
    if(runs[at-1]<first.total*5/11)continue
    const values=[]
    let i=at+6,unit=first.total
    while(i+6<runs.length){
      const next=symbol(runs,i)
      if(!next||next.total>unit*1.5||next.total<unit/1.5)break
      values.push(next.value)
      unit=next.total
      i+=6
    }
    if(values.length<2)continue
    const check=values.pop()
    // 終止碼前兩條為 2、3 模組
    const tail=runs[i]*11/unit
    if(!(tail>1.2&&tail<3.2))continue
    if(values.some(v=>v>94))continue
    if(values.reduce((sum,v,k)=>sum+v*(k+1),startB)%103!==check)continue
    return String.fromCharCode(...values.map(v=>v+32))
  }
  return null
}

// 一列亮度值（0 至 255）解成文字，讀不到回傳 null
export function decodeRow(row){
  const n=row.length
  if(n<60)return null
  let min=255,max=0
  for(let i=0;i<n;i++){
    if(row[i]<min)min=row[i]
    if(row[i]>max)max=row[i]
  }
  if(max-min<40)return null
  // 以區域明暗中點補償光線不均。區域對比太低視為白底
  const size=Math.max(8,n>>4),blocks=Math.ceil(n/size)
  const lows=new Array(blocks).fill(255),highs=new Array(blocks).fill(0)
  for(let i=0;i<n;i++){
    const k=Math.floor(i/size)
    if(row[i]<lows[k])lows[k]=row[i]
    if(row[i]>highs[k])highs[k]=row[i]
  }
  const runs=[]
  let dark=false,length=0
  for(let i=0;i<n;i++){
    const k=Math.floor(i/size)
    const low=Math.min(lows[k-1]??255,lows[k],lows[k+1]??255)
    const high=Math.max(highs[k-1]??0,highs[k],highs[k+1]??0)
    const now=high-low>=(max-min)/4&&row[i]<(low+high)/2
    if(now===dark)length++
    else{
      runs.push(length)
      dark=now
      length=1
    }
  }
  runs.push(length)
  // 也試反方向，條碼倒著拿一樣能讀
  const back=runs.slice().reverse()
  if(dark)back.unshift(0)
  return decodeRuns(runs)??decodeRuns(back)
}

// 影像資料（RGBA）取多條水平掃描線
export function decodeImage({data,width,height},lines=24){
  const row=new Uint8Array(width)
  for(let k=1;k<=lines;k++){
    const y=Math.floor(height*k/(lines+1))
    for(let x=0;x<width;x++){
      const i=(y*width+x)*4
      row[x]=(data[i]*3+data[i+1]*6+data[i+2])/10
    }
    const text=decodeRow(row)
    if(text)return text
  }
  return null
}
