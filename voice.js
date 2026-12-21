// 打字查詢的規則比對。不是 AI，也不連任何服務
export const examples=['端子還剩多少','缺什麼料','工單 03 會晚交嗎','產線負荷如何']

const aliases={
  'TB-25':['端子台','端子'],'TB-END':['端子止擋','止擋','止檔'],
  'RY-24':['繼電器','繼電'],'MCB-10':['斷路器','無熔絲'],
  'PSU-24':['電源供應器','電供','電源'],'DIN-35':['鋁導軌','導軌','鋁軌'],
  'DUCT-40':['配線槽','線槽'],'W-075':['控制線'],'W-20':['電源線','電源'],
  'MK-TUBE':['線號套管','套管','線號'],
  'MC-18':['電磁接觸器','接觸器'],'OL-18':['熱過載電驛','積熱電驛','過載'],'MCCB-100':['無熔絲開關'],
  'VFD-22':['變頻器','變頻'],'PLC-16':['可程式控制器','PLC'],'HMI-07':['人機介面','人機','觸控螢幕'],
  'PB-22':['按鈕開關','按鈕'],'PL-22':['指示燈'],'FAN-12':['散熱風扇','風扇'],'MTR-3P':['多功能電表','電表'],'BUS-CU':['銅排']
}
const digits={一:1,二:2,兩:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9}
const filler=/還剩多少|還有多少|剩多少|有多少|多少|庫存|在庫|還剩|還有|剩下|幾個|幾米|幾台|查詢|幫我|請問|夠不夠|夠嗎|缺不缺|有沒有|現在|目前|[查的嗎呢啊吧缺]/g

const clean=text=>String(text??'').normalize('NFKC').toUpperCase().replace(/[\s，。！？、,.!?「」『』:：;；]/g,'')
const num=n=>Number.isInteger(n)?String(n):n.toFixed(1)

function matchParts(q,parts){
  let best=0,hits=[]
  for(const p of parts){
    const names=[p.code,p.code.replace(/-/g,''),p.name,...(aliases[p.code]||[])].map(clean).filter(x=>x.length>1)
    const size=Math.max(0,...names.filter(x=>q.includes(x)).map(x=>x.length))
    if(!size)continue
    if(size>best){best=size;hits=[p]}
    else if(size===best)hits.push(p)
  }
  if(hits.length)return hits
  // 匯入資料沒有別名表。去掉問句用語後，以關鍵字比對品名
  const key=q.replace(filler,'')
  return key.length>1?parts.filter(p=>clean(p.name).includes(key)):[]
}

function partLine(p){
  const u=p.unit||''
  if(p.demand!==undefined)return `${p.name||p.code} ${p.code}：在庫 ${num(p.hand)} ${u}，已留 ${num(p.reserved)}，可用 ${num(p.free)}，在途 ${num(p.incoming)}。`+
    `以 ${p.panels} 盤試算需求 ${num(p.demand)}，${p.shortage?`缺 ${num(p.shortage)}，建議訂 ${num(p.buy)}`:'不缺'}。`
  // 每個料都是全廠共用的實際帳：在庫、各單留料、已訂未到
  const quoted=p.quoted.map(x=>`工單 ${x.id} 缺 ${num(x.shortage)}`).join('、')
  return `${p.name} ${p.code}：在庫 ${num(p.hand)} ${u}，已留 ${num(p.reserved)}，未留可用 ${num(p.free)}，已訂未到 ${num(p.incoming)}。`+
    `${p.shortage?`已接單工單共缺 ${num(p.shortage)} ${u}。`:'已接單工單不缺。'}${quoted?`未接單估算：${quoted}。`:''}`
}

function orderLine(o){
  const when=o.finish?`預計 D${o.finish} 完工，${o.late?`晚交 ${o.late} 天`:'準時'}`:o.accepted?'排程暫停':'尚未排程'
  const primary=o.shortage?`${o.primary.name}缺 ${o.shortage} ${o.primary.unit}`:o.accepted?`${o.primary.name}已留 ${o.reserved}、已領 ${o.issued}、待領 ${o.pending}`:`${o.primary.name}不缺`
  const others=o.lacks.filter(x=>x.code!==o.primary.code)
  const rest=others.length?`另缺${others.map(x=>`${x.name} ${num(x.shortage)} ${x.unit}`).join('、')}`:`材料表其餘 ${o.items-1} 項不缺`
  return `工單 ${o.id} ${o.customer} ${o.typeName} ${o.panels} 盤，${o.stage}，承諾 D${o.due}，${when}，${primary}，${rest}。`
}

// view：{source, parts, orders, lines}。回傳 {kind, text}
export function answer(question,view){
  const {parts=[],orders=[],lines=[]}=view
  const imported=view.source==='import'
  const help=imported?'可以問匯入資料的料號或品名，例如「TB-25 還剩多少」或「缺什麼料」。':
    `可以問：${examples.map(x=>'「'+x+'」').join('、')}。`
  let q=clean(question)
  if(!q)return {kind:'unknown',text:'請輸入問題。'+help}
  q=q.replace(/(工單|訂單|單號|第)([一二兩三四五六七八九])/g,(_,a,b)=>a+digits[b])
    .replace(/([一二兩三四五六七八九])(號|張)/g,(_,a,b)=>digits[a]+b)
  const id=/(?:工單|訂單|單號|WO-?)0*(\d{1,3})/.exec(q)||/0*(\d{1,3})號(?:工單|訂單|單)/.exec(q)
  if(id&&!imported){
    const o=orders.find(o=>Number(o.id)===Number(id[1]))
    return o?{kind:'order',text:orderLine(o)}:
      {kind:'order',text:`查無工單 ${id[1].padStart(2,'0')}。目前有工單 ${orders.map(o=>o.id).join('、')}。`}
  }
  const hits=matchParts(q,parts)
  if(hits.length)return {kind:'part',text:hits.slice(0,3).map(partLine).join('\n')+(hits.length>3?`\n另有 ${hits.length-3} 項相符，請輸入完整品名或料號。`:'')}
  if(!imported&&/晚交|逾期|延遲|延誤|來不及|趕不上|交期|準時/.test(q)){
    const late=orders.filter(o=>o.late)
    const idle=orders.filter(o=>!o.finish)
    return {kind:'late',text:(late.length?late.map(o=>`工單 ${o.id} 預計 D${o.finish}，比承諾 D${o.due} 晚 ${o.late} 天。`).join(''):'已排程的工單都準時。')+
      (idle.length?`尚未排程：工單 ${idle.map(o=>o.id).join('、')}。`:'')}
  }
  if(!imported&&/產線|負荷|產能|稼動|哪條線|哪一線|忙/.test(q)){
    return {kind:'load',text:lines.map(x=>x.idle?`${x.name}（工單 ${x.id}）${x.idle}。`:
      `${x.name}（工單 ${x.id}）${view.horizon} 天平均負荷 ${x.load}%。`).join('')+'負荷為各工單獨立試算加總。'}
  }
  if(/缺|不夠|不足|要訂|要買|採購|補料/.test(q)){
    if(imported){
      const short=parts.filter(p=>p.shortage)
      return {kind:'shortage',text:short.length?`以 ${parts[0].panels} 盤試算，缺 ${short.length} 項：`+
        short.slice(0,6).map(p=>`${p.name||p.code} 缺 ${num(p.shortage)} ${p.unit||''}、建議訂 ${num(p.buy)}`).join('；')+
        (short.length>6?`；另有 ${short.length-6} 項`:'')+'。':`以 ${parts[0]?.panels??0} 盤試算，匯入的料都不缺。`}
    }
    const short=orders.filter(o=>o.lacks.length)
    const tail='每張工單依自己盤型的材料表核對全部料件，同一料由各單依接單先後留料。'
    return {kind:'shortage',text:short.length?short.map(o=>`工單 ${o.id}（${o.stage}）`+o.lacks.map(x=>
      `${x.code==='TB-25'?'端子':x.name}缺 ${num(x.shortage)} ${x.unit}${x.buy?`，建議訂 ${num(x.buy)}`:x.ordered?`，已訂未到 ${num(x.ordered)}`:''}`).join('；')+'。').join('')+tail:
      '目前沒有工單缺料。'+tail}
  }
  if(!imported&&/工單|訂單|幾張|總覽|狀況|進度/.test(q))
    return {kind:'orders',text:`共 ${orders.length} 張訂單。`+orders.map(orderLine).join('')}
  if(/庫存|在庫|料件/.test(q)&&parts.length)
    return {kind:'part',text:(imported?`匯入資料共 ${parts.length} 項料。`:'')+partLine(parts[0])+(imported?'':'其他料請輸入品名，例如「繼電器還剩多少」。')}
  return {kind:'unknown',text:'這句話對不到規則。'+help}
}
