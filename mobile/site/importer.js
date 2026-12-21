// BOM 與庫存表匯入。全部在本機解析，不上傳
import {suggest,demandOf} from './ledger.js'

export const maxBytes=5e6
// 以下上限都在解析途中檢查，超過就立刻停止，不先把整份資料建出來
// maxRows 資料列、maxParsedRows 單張表的非空白列、maxColumn 欄數、maxCell 單格字數
const maxRows=2000,maxParsedRows=5000,maxLine=1048576,maxColumn=256,maxCell=2000
const maxTypes=20
const maxErrors=50,maxStrings=100000,maxSheets=20,maxStyles=5000,maxRels=1000
// 單一內部檔與整本活頁簿實際解壓出的位元組上限
const maxEntry=1e7,maxUnzipped=2e7,maxTag=4000
const fields={
  code:{title:'料號',names:['料號','料件編號','品號'],text:true},
  name:{title:'品名',names:['品名','品名規格','名稱'],text:true},
  unit:{title:'單位',names:['單位'],text:true},
  type:{title:'盤型',names:['盤型','盤型代號','盤型代碼'],text:true},
  each:{title:'每盤用量',names:['每盤用量','每盤固定用量','用量'],min:0,max:99999,positive:true},
  loss:{title:'損耗率%',names:['損耗率%','損耗%','損耗率','預設損耗率%'],min:0,max:100},
  price:{title:'單價',names:['單價','單位成本'],min:0,max:9999999},
  hand:{title:'在庫',names:['在庫','在庫量','庫存','現有庫存','期初庫存'],min:0,max:9999999},
  reserved:{title:'已留',names:['已留','已留量','保留量','他單留'],min:0,max:9999999},
  incoming:{title:'在途',names:['在途','已訂未到','在途量'],min:0,max:9999999},
  safety:{title:'安全庫存',names:['安全庫存','安全量'],min:0,max:9999999},
  pack:{title:'包裝量',names:['包裝量','採購包裝量'],min:0,max:9999999,positive:true}
}
const kinds={
  bom:{label:'BOM',need:['code','each'],use:['type','code','name','unit','each','loss','price']},
  stock:{label:'庫存表',need:['code','hand'],use:['code','name','unit','hand','reserved','incoming','safety','pack']}
}
const tidy=v=>String(v??'').normalize('NFKC').trim()
const clip=(v,n=20)=>{
  const s=String(v)
  return s.length>n?s.slice(0,n)+'…':s
}
// 去掉空白與括號註記，例如「包裝量（個）」。單次掃描，長度先截短
function headerKey(v){
  const s=tidy(String(v??'').slice(0,200))
  let out='',open=false
  for(const ch of s){
    if(open){
      if(ch===')'||ch==='）')open=false
    }else if(ch==='('||ch==='（')open=true
    else if(!/\s/.test(ch))out+=ch
  }
  return out
}
const letter=i=>{
  let s=''
  for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s
  return s
}

// 回傳 {rows, lines}。空白列不建立也不計數，lines 是各列在檔案裡的列號。
// 列數、欄數、單格字數一超過上限就丟出錯誤，不會先把整份檔案展開
export function parseCsv(text){
  const rows=[],lines=[]
  let row=[],cell='',quoted=false,filled=false,line=1
  const endCell=()=>{
    if(row.length>=maxColumn)throw Error(`第 ${line} 列超過 ${maxColumn} 欄，請刪除多餘的欄。`)
    row.push(cell)
    cell=''
  }
  const endRow=()=>{
    endCell()
    if(filled){
      if(rows.length>=maxParsedRows)throw Error(`超過 ${maxParsedRows} 列，請刪減後再匯入。`)
      rows.push(row)
      lines.push(line)
    }
    row=[]
    filled=false
    line++
  }
  for(let i=text.charCodeAt(0)===0xFEFF?1:0;i<text.length;i++){
    const ch=text[i]
    if(quoted){
      if(ch!=='"'){
        if(cell.length>=maxCell)throw Error(`第 ${line} 列有一格超過 ${maxCell} 字，或引號沒有結尾。`)
        cell+=ch
        filled=true
      }else if(text[i+1]==='"'){cell+='"';i++}
      else quoted=false
    }else if(ch==='"'&&!cell)quoted=true
    else if(ch===',')endCell()
    else if(ch==='\n'||ch==='\r'){
      if(ch==='\r'&&text[i+1]==='\n')i++
      endRow()
    }else{
      if(cell.length>=maxCell)throw Error(`第 ${line} 列有一格超過 ${maxCell} 字。`)
      cell+=ch
      if(ch!==' '&&ch!=='\t'&&ch!=='\u3000')filled=true
    }
  }
  if(quoted)throw Error(`第 ${line} 列的引號沒有結尾。`)
  if(cell||row.length)endRow()
  return {rows,lines}
}

// Excel 在台灣另存 CSV 常是 Big5
export function decodeText(bytes){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{
    try{return new TextDecoder('big5').decode(bytes)}
    catch{throw Error('文字編碼無法辨識，請另存為 UTF-8 的 CSV。')}
  }
}

const u16=(b,i)=>b[i]|b[i+1]<<8
const u32=(b,i)=>(b[i]|b[i+1]<<8|b[i+2]<<16|b[i+3]<<24)>>>0

const tooBig=()=>Error('.xlsx 內容過大，請縮小資料後再匯入。')
const badZip=()=>Error('不是有效的 .xlsx 檔。舊版 .xls 或加密的活頁簿請另存為 .xlsx 或 CSV。')

// 邊解壓邊累計實際輸出量，超過上限立刻中止。不信任 ZIP 目錄申報的大小
async function inflate(data,budget){
  if(typeof DecompressionStream==='undefined')throw Error('這個瀏覽器無法解開 .xlsx，請改用 CSV。')
  const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks=[]
  let size=0
  for(;;){
    let step
    try{step=await reader.read()}catch{throw badZip()}
    if(step.done)break
    size+=step.value.length
    budget.left-=step.value.length
    if(size>maxEntry||budget.left<0){
      reader.cancel().catch(()=>{})
      throw tooBig()
    }
    chunks.push(step.value)
  }
  const out=new Uint8Array(size)
  let at=0
  for(const c of chunks){out.set(c,at);at+=c.length}
  return out
}

// 只讀需要的檔。回傳 路徑 → 讀取函式
function zipEntries(b){
  if(b.length<22||u32(b,0)!==0x04034b50)throw badZip()
  let end=b.length-22
  const stop=Math.max(0,b.length-22-65535)
  while(end>=stop&&u32(b,end)!==0x06054b50)end--
  if(end<stop)throw badZip()
  const entries=new Map(),budget={left:maxUnzipped}
  let at=u32(b,end+16)
  for(let n=u16(b,end+10);n>0;n--){
    if(at+46>b.length||u32(b,at)!==0x02014b50)throw badZip()
    const method=u16(b,at+10),packed=u32(b,at+20),size=u32(b,at+24)
    const nameSize=u16(b,at+28),local=u32(b,at+42)
    const name=new TextDecoder().decode(b.subarray(at+46,at+46+nameSize))
    entries.set(name,async()=>{
      if(size>maxEntry)throw tooBig()
      if(local+30>b.length||u32(b,local)!==0x04034b50)throw badZip()
      const start=local+30+u16(b,local+26)+u16(b,local+28)
      if(start+packed>b.length)throw badZip()
      const data=b.subarray(start,start+packed)
      if(method===8)return inflate(data,budget)
      if(method!==0)throw Error('.xlsx 的壓縮方式不支援，請另存為 CSV。')
      budget.left-=data.length
      if(budget.left<0)throw tooBig()
      return data
    })
    at+=46+nameSize+u16(b,at+30)+u16(b,at+32)
  }
  return entries
}

const entity={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}
// 壞的字元參照換成替代字元，不丟出英文錯誤
const unescape=s=>s.replace(/&(#x[0-9a-f]{1,8}|#\d{1,9}|\w{1,10});/gi,(all,k)=>{
  if(k[0]!=='#')return entity[k]??all
  const code=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1))
  return code>0&&code<=0x10FFFF&&!(code>=0xD800&&code<=0xDFFF)?String.fromCodePoint(code):'\uFFFD'
})
const attr=(tag,name)=>new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1]
const badXml=what=>Error(`.xlsx 內容格式錯誤：${what}。請用 Excel 重新另存後再匯入。`)

// 單次往前掃描取出 <name …>…</name>。找不到結尾就報錯，不回頭重找
function* elements(xml,name,needClose=true){
  const open='<'+name,close='</'+name+'>'
  let at=0
  for(;;){
    const start=xml.indexOf(open,at)
    if(start<0)return
    const next=xml[start+open.length]
    if(next!=='>'&&next!=='/'&&next!==' '&&next!=='\t'&&next!=='\n'&&next!=='\r'){
      at=start+open.length
      continue
    }
    const gt=xml.indexOf('>',start)
    if(gt<0)throw badXml(`<${name}> 標籤沒有結尾`)
    if(gt-start>maxTag)throw badXml(`<${name}> 標籤過長`)
    const empty=xml[gt-1]==='/'
    const tag=xml.slice(start+open.length,empty?gt-1:gt)
    if(empty||!needClose){
      yield {tag,body:''}
      at=gt+1
      continue
    }
    const stop=xml.indexOf(close,gt)
    if(stop<0)throw badXml(`<${name}> 沒有對應的結尾標籤`)
    yield {tag,body:xml.slice(gt+1,stop)}
    at=stop+close.length
  }
}
// 取出所有 <t>，略過注音標示
function texts(xml){
  let plain='',at=0
  for(;;){
    const start=xml.indexOf('<rPh',at)
    if(start<0)break
    const stop=xml.indexOf('</rPh>',start)
    if(stop<0)throw badXml('<rPh> 沒有對應的結尾標籤')
    plain+=xml.slice(at,start)
    at=stop+6
  }
  plain+=xml.slice(at)
  // 超過單格字數上限的部分不保留
  let out=''
  for(const t of elements(plain,'t')){
    out+=unescape(t.body.slice(0,maxCell))
    if(out.length>=maxCell)return out.slice(0,maxCell)
  }
  return out
}
// 樣式表中屬於百分比格式的儲存格樣式編號
function percentStyles(xml){
  const custom=new Set([9,10])
  for(const f of elements(xml,'numFmt',false)){
    if((attr(f.tag,'formatCode')||'').includes('%'))custom.add(Number(attr(f.tag,'numFmtId')))
    if(custom.size>=maxStyles)break
  }
  const found=new Set()
  for(const block of elements(xml,'cellXfs')){
    let i=0
    for(const xf of elements(block.body,'xf',false)){
      if(custom.has(Number(attr(xf.tag,'numFmtId'))))found.add(i)
      if(++i>=maxStyles)break
    }
    break
  }
  return found
}

// 回傳 [{name, rows, lines}]。rows 只含檔案裡實際出現的列，lines 是各列在試算表上的列號
export async function readXlsx(bytes){
  const files=zipEntries(bytes)
  const read=async path=>files.has(path)?new TextDecoder().decode(await files.get(path)()):''
  const book=await read('xl/workbook.xml')
  if(!book)throw Error('不是有效的 .xlsx 檔：找不到活頁簿。')
  const rels=new Map()
  for(const r of elements(await read('xl/_rels/workbook.xml.rels'),'Relationship',false)){
    if(rels.size>=maxRels)break
    rels.set(attr(r.tag,'Id'),attr(r.tag,'Target'))
  }
  const strings=[]
  for(const si of elements(await read('xl/sharedStrings.xml'),'si')){
    if(strings.length>=maxStrings)throw Error(`共用字串超過 ${maxStrings} 筆，請刪減資料後再匯入。`)
    strings.push(texts(si.body))
  }
  const percent=percentStyles(await read('xl/styles.xml'))
  const sheets=[]
  for(const s of elements(book,'sheet',false)){
    const index=sheets.length
    if(index>=maxSheets)throw Error(`活頁簿的工作表超過 ${maxSheets} 張，請只留 BOM 與庫存表。`)
    const target=rels.get(attr(s.tag,'r:id'))||`worksheets/sheet${index+1}.xml`
    const xml=await read(target[0]==='/'?target.slice(1):'xl/'+target)
    const rows=[],lines=[]
    let line=0
    for(const r of elements(xml,'row')){
      const given=attr(r.tag,'r')
      line=given===undefined?line+1:/^\d{1,7}$/.test(given)?Number(given):NaN
      if(!(line>=1&&line<=maxLine))throw badXml(`列號「${clip(given)}」超出 1 至 ${maxLine}`)
      const row=[]
      let column=0,filled=false
      for(const c of elements(r.body,'c')){
        const ref=/^[A-Z]{1,3}(?=\d|$)/.exec(attr(c.tag,'r')||'')?.[0]
        if(ref)column=[...ref].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)
        else if(attr(c.tag,'r')!==undefined)throw badXml(`儲存格位置「${clip(attr(c.tag,'r'))}」無法辨識`)
        else column++
        if(!(column>=1&&column<=maxColumn))throw badXml(`欄位超出 ${maxColumn} 欄`)
        const type=attr(c.tag,'t')
        let v
        if(type==='inlineStr')v=texts(c.body)
        else for(const x of elements(c.body,'v')){v=unescape(x.body.slice(0,maxCell));break}
        // 空白儲存格不占位置
        if(v===undefined||v==='')continue
        filled=true
        if(type==='inlineStr')row[column-1]=v
        else if(type==='s')row[column-1]=strings[Number(v)]??''
        // 百分比格式的儲存格存的是小數，例如 5% 存成 0.05
        else if(!type&&percent.has(Number(attr(c.tag,'s')))&&v!==''&&Number.isFinite(Number(v)))
          row[column-1]=Number((Number(v)*100).toPrecision(12))+'%'
        else row[column-1]=v
      }
      // 空白列不建立也不計數
      if(!filled)continue
      if(rows.length>=maxParsedRows)throw Error(`工作表超過 ${maxParsedRows} 列，請刪減後再匯入。`)
      rows.push(row)
      lines.push(line)
    }
    sheets.push({name:unescape(attr(s.tag,'name')||`工作表${index+1}`),rows,lines})
  }
  return sheets
}

const blank=row=>!row||!row.some(v=>tidy(v))

// 一張表可同時是 BOM 與庫存表。回傳 {tables, errors}
export function readTable(rows,where='',lines){
  const no=i=>lines?lines[i]:i+1
  const top=rows.findIndex(row=>!blank(row))
  if(top<0)return {tables:[],errors:[`${where}沒有資料。`],empty:true}
  if(rows.length>maxParsedRows)return {tables:[],errors:[`${where}超過 ${maxParsedRows} 列，請刪減後再匯入。`]}
  const columns=new Map()
  // 錯誤最多收 maxErrors 筆，之後不再檢查
  const errors=[]
  const full=()=>errors.length>=maxErrors
  const done=()=>({tables:[],errors:full()?[...errors.slice(0,maxErrors),`${where}錯誤超過 ${maxErrors} 筆，其餘略。請先修正上面的問題再匯入。`]:errors})
  rows[top].forEach((v,i)=>{
    if(full())return
    const key=headerKey(v)
    const field=Object.keys(fields).find(f=>fields[f].names.includes(key))
    if(!field)return
    if(columns.has(field))errors.push(`${where}第 ${no(top)} 列 ${letter(i)} 欄：「${clip(tidy(String(v).slice(0,200)))}」與 ${letter(columns.get(field))} 欄重複，請只留一欄。`)
    else columns.set(field,i)
  })
  const found=Object.keys(kinds).filter(k=>kinds[k].need.slice(1).every(f=>columns.has(f)))
  if(!found.length)return {tables:[],errors:[`${where}看不出是哪種表。第 ${no(top)} 列標題需有「每盤用量」（BOM）或「在庫」（庫存表）欄。`],unknown:true}
  if(!columns.has('code'))errors.push(`${where}第 ${no(top)} 列標題缺少必要欄位「料號」。`)
  const body=[]
  for(let i=top+1;i<rows.length;i++)if(!blank(rows[i]))body.push(i)
  if(!body.length)errors.push(`${where}只有標題，沒有資料列。`)
  if(body.length>maxRows)errors.push(`${where}資料超過 ${maxRows} 列，請分批或刪減。`)
  if(errors.length)return done()
  const used=[...new Set(found.flatMap(k=>kinds[k].use))].filter(f=>columns.has(f))
  const seen=new Map(),items=[]
  for(const i of body){
    if(full())break
    const item={}
    let codeAt=''
    for(const f of used){
      const spec=fields[f],col=columns.get(f),raw=tidy(rows[i][col])
      const plain=String(rows[i][col]??'').trim()
      const at=`${where}第 ${no(i)} 列「${spec.title}」欄（${letter(col)} 欄）：`
      if(spec.text){
        if(f==='code'){
          const code=raw.toUpperCase()
          if(!code)errors.push(at+'料號不可空白。')
          else if(code.length>40)errors.push(at+'料號超過 40 個字。')
          else codeAt=at
          item.code=code
        }else if(f==='type'){
          // 盤型代號：空白表示未指定。同一份檔可放多張材料表
          const type=raw.toUpperCase()
          if(type.length>20)errors.push(at+'盤型代號超過 20 個字。')
          else if(type)item.type=type
        }else item[f]=plain.slice(0,60)
        continue
      }
      if(!raw){
        if(kinds.bom.need.includes(f)&&found.includes('bom')||kinds.stock.need.includes(f)&&found.includes('stock'))
          errors.push(at+'不可空白，請填數字。')
        continue
      }
      // 只有損耗率可帶百分比符號。接受科學記號，例如 1E-3
      if(raw.length>40){
        errors.push(at+`「${clip(raw)}」超過 40 個字，不是有效的數字。`)
        continue
      }
      const text=raw.replace(/,/g,'').replace(f==='loss'?/%$/:/^$/,'')
      const value=/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,3})?$/i.test(text)?Number(text):NaN
      if(!Number.isFinite(value))errors.push(at+`「${clip(raw)}」不是數字。`)
      else if(value<spec.min)errors.push(at+`${clip(raw)} 不可為負數。`)
      else if(spec.positive&&value===0)errors.push(at+'必須大於 0。')
      else if(value>spec.max)errors.push(at+`${clip(raw)} 超過上限 ${spec.max}。`)
      else item[f]=value
    }
    // 同一盤型內料號不可重複；不同盤型可以用同一個料
    if(codeAt){
      const key=(item.type??'')+'\u0000'+item.code
      if(seen.has(key))errors.push(codeAt+`「${item.code}」與第 ${seen.get(key)} 列重複。`)
      else seen.set(key,no(i))
    }
    if(item.reserved>item.hand)errors.push(`${where}第 ${no(i)} 列「已留」欄（${letter(columns.get('reserved'))} 欄）：已留 ${item.reserved} 大於在庫 ${item.hand}。`)
    items.push(item)
  }
  // 庫存表不分盤型：同時含庫存欄與盤型欄時，同料號仍不可重複
  if(found.includes('stock')&&!errors.length&&items.some(x=>x.type)){
    const once=new Map()
    for(const [n,x] of items.entries()){
      if(full())break
      if(once.has(x.code))errors.push(`${where}第 ${no(body[n])} 列「料號」欄（${letter(columns.get('code'))} 欄）：庫存表的「${x.code}」與第 ${once.get(x.code)} 列重複。`)
      else once.set(x.code,no(body[n]))
    }
  }
  const types=new Set(items.map(x=>x.type??''))
  if(types.size>maxTypes)errors.push(`${where}一份檔最多放 ${maxTypes} 種盤型，這份有 ${types.size} 種。`)
  if(errors.length)return done()
  return {errors,tables:found.map(kind=>({kind,label:kinds[kind].label,items:items.map(x=>
    Object.fromEntries(kinds[kind].use.filter(f=>x[f]!==undefined).map(f=>[f,x[f]])))}))}
}

// 錯誤清單整體也有上限
export function limitErrors(errors){
  return errors.length>maxErrors+1?[...errors.slice(0,maxErrors),`錯誤共 ${errors.length} 筆，只列前 ${maxErrors} 筆。`]:errors
}

// 讀一個檔。有任何錯就整檔不採用
export async function readFile(name,bytes){
  name=clip(name,60)
  const fail=message=>({tables:[],errors:[`${name}：${message}`]})
  if(bytes.length>maxBytes)return fail('檔案超過 5 MB，請縮小後再匯入。')
  if(!bytes.length)return fail('檔案是空的。')
  let sheets
  try{
    if(/\.xlsx$/i.test(name))sheets=await readXlsx(bytes)
    else if(/\.(csv|txt)$/i.test(name))sheets=[{name:'',...parseCsv(decodeText(bytes))}]
    else return fail('只支援 .xlsx 與 .csv。舊版 .xls 請另存為 .xlsx。')
  }catch(err){return fail(err.message)}
  const results=sheets.map(sheet=>readTable(sheet.rows,`${name}${sheet.name?`〔${clip(sheet.name,30)}〕`:''}`,sheet.lines))
  // 活頁簿裡的說明頁或空白頁可略過，但至少要有一張看得懂
  const useful=results.filter(r=>!r.unknown&&!r.empty)
  const picked=useful.length?useful:results
  const errors=limitErrors(picked.flatMap(r=>r.errors))
  return {tables:errors.length?[]:picked.flatMap(r=>r.tables.map(t=>({...t,file:name}))),errors}
}

// 與內建估料同一套算法與取位（ledger.demandOf）：有損耗進位到小數一位，沒有損耗進位到整數
export function trial(bom,stock,panels){
  if(!(Number.isInteger(panels)&&panels>=1&&panels<=999))throw Error('盤數請填 1 至 999 的整數')
  const shelf=new Map((stock||[]).map(x=>[x.code,x]))
  // 提醒只留前 maxErrors 筆，總數另記
  const warnings=[]
  let missing=0
  const rows=bom.map(b=>{
    const inv=shelf.get(b.code)
    if(!inv&&++missing<=maxErrors)warnings.push(`BOM 料號 ${b.code} 在庫存表找不到，在庫以 0 計。`)
    const {hand=0,reserved=0,incoming=0,safety=0,pack=1}=inv||{}
    const loss=b.loss||0
    const demand=demandOf(b.each,panels,loss)
    const free=Math.round((hand-reserved)*10)/10
    return {code:b.code,name:b.name||inv?.name||'',unit:b.unit||inv?.unit||'',each:b.each,loss,panels,demand,
      hand,reserved,free,incoming,safety,pack,
      shortage:Math.max(0,Math.round((demand-free)*10)/10),
      buy:Math.round(suggest(demand,{free,pack,incoming,safety})*1000)/1000,
      cents:b.price===undefined?null:Math.round(demand*b.price*100)}
  })
  const priced=rows.every(r=>r.cents!==null)
  return {rows,warnings,missing,panels,short:rows.filter(r=>r.shortage).length,
    materials:priced?rows.reduce((n,r)=>n+r.cents,0)/100:null}
}

// 匯入的 BOM 依「盤型」欄分組。沒有這一欄或空白的列歸在代號空字串
export function byType(items){
  const groups=new Map()
  for(const {type='',...row} of items){
    if(!groups.has(type))groups.set(type,[])
    groups.get(type).push(row)
  }
  return [...groups].map(([type,items])=>({type,items}))
}
