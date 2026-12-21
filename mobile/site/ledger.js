export const brand='SUXI.AI. Ver.1.0'
export function initial(){
  return {revision:1, panels:10, per:6, confirmed:true, versions:[], accepted:false,
    ordered:0, received:0, issued:0, history:[]}
}

// 料號、品名、每盤用量、單價、損耗百分比、可用、包裝、在途、安全量
export const catalog=[
  ['TB-25','端子台',6,8.5,0,30],['TB-END','端子止擋',2,6,0,30],
  ['RY-24','繼電器',8,95,0,30,1,20],['MCB-10','斷路器',1,180,0,12],
  ['PSU-24','電源供應器',1,620,0,6],['DIN-35','鋁導軌',1.2,45,3,18.4,2],
  ['DUCT-40','配線槽',2.4,60,3,14,2],['W-075','控制線',26,4.2,5,159,100],
  ['W-20','電源線',3,9.8,5,60,100],['MK-TUBE','線號套管',1.3,3,10,30,50,0,10]
].map(([code,name,each,price,loss,free,pack=1,incoming=0,safety=0])=>
  ({code,name,each,price,loss,free,pack,incoming,safety,unit:loss?'米':name==='電源供應器'?'台':'個'}))

// 需求含損耗。有損耗的料進位到小數一位，沒有損耗的進位到整數。每盤用量取到小數三位
export function demandOf(each,n,loss){
  const scale=loss?10:1
  return Math.ceil(Math.round(each*1000)*n*(100+loss)*scale/100000)/scale
}

// 建議訂計入安全量、可用、在途，再按包裝進位
export function suggest(demand,{free,pack=1,incoming=0,safety=0}){
  return Math.ceil(Math.max(0,Math.round((demand+safety-free-incoming)*10))/(10*pack))*pack
}

export function estimate(s){
  const {panels:n,per}=s
  const rows=catalog.map((part,i)=>{
    const each=i?part.each:per
    const demand=demandOf(each,n,part.loss)
    // 端子可用量隨全廠庫存變動，其餘為估料用靜態數
    const buy=suggest(demand,i?part:{...part,free:terminalFree(s)})
    return {name:part.name,each,demand,buy,cents:Math.round(demand*part.price*100),unit:part.unit}
  })
  const materials=rows.reduce((sum,r)=>sum+r.cents,0)
  const base=materials+n*(3500+12*450+500)*100
  const unit=Math.ceil(base/(75*n)), shipping=Math.ceil(2000/.75)
  const subtotal=unit*n+shipping, tax=Math.round(subtotal/20)
  return {rows,materials:materials/100,cost:base/100+2000,panels:n,per,unit,shipping,subtotal,tax,total:subtotal+tax}
}

// 未接單時端子的未留料可用量。base、other 由 factory.js 依全廠工單填入
function terminalFree(s){
  return (s.base??45)+(s.received??0)-(s.issued??0)-(s.other??15)
}

export function customer({panels,unit,shipping,subtotal,tax,total}){
  return {panels,unit,shipping,subtotal,tax,total}
}

export function stock(s){
  const hand=(s.base??45)+s.received-s.issued, pending=s.panels*s.per-s.issued
  const available=hand-(s.other??15), shortage=Math.max(0,pending-available)
  return {hand,pending,available,shortage,reserved:s.accepted?Math.min(pending,available):0,
    buy:Math.max(0,shortage-s.ordered)}
}

function requireValid(ok,message){
  if(!ok) throw Error(message)
}

export function transact(state,action,value,index=state.versions.length-1){
  const s=structuredClone(state)
  const q=s.versions.at(-1)
  const {pending,reserved}=stock(s)
  const valid=n=>Number.isInteger(n)&&n>=1&&n<=999
  s.history.unshift(action)
  if(['登記已訂','到貨補留','領料','退料'].includes(action)){
    requireValid(s.accepted,'請先接單')
    requireValid(valid(value),'數量請填 1 至 999 的整數')
    s.history[0]+= ' × '+value
    if(s.simulation?.trial)s.simulation.trial=false
    if(action==='登記已訂') s.ordered+=value
    if(action==='到貨補留'){
      requireValid(value<=s.ordered,'超過已訂未到數量')
      s.ordered-=value
      s.received+=value
    }
    if(action==='領料'){
      requireValid(value<=Math.min(pending,reserved),'超過本單留料或待領量')
      s.issued+=value
    }
    if(action==='退料'){
      requireValid(value<=s.issued,'超過已領數量')
      s.issued-=value
    }
    return s
  }
  requireValid(!s.accepted,'已轉工單')
  requireValid(index===s.versions.length-1,'只能操作最新版')
  switch(action){
    case '估料':
      requireValid(!q&&valid(value),'盤數請填 1 至 999 的整數')
      s.panels=value
      break
    case '變更端子':
      s.per=s.per===6?9:6
      s.revision++
      s.confirmed=false
      break
    case '工程確認': s.confirmed=true; break
    case '定稿鎖價':
    case '修訂定稿':
      requireValid(Boolean(q)===(action==='修訂定稿'),'請確認版本')
      requireValid(s.confirmed,'請先工程確認')
      s.versions.push({...estimate(s),revision:s.revision})
      break
    case '接單轉工單':
      requireValid(s.confirmed&&q?.revision===s.revision&&q.per===s.per&&q.panels===s.panels,'材料表已變更，請工程確認並修訂定稿')
      s.accepted=true
      break
    default: throw Error('未知操作')
  }
  return s
}

// 僅支援內建、無引號的數值樣本
export function preview(csv){
  const [fields,row]=csv.split('\n').map(line=>line.split(','))
  const data={料號:'TB-25',單位成本:8.5,安全庫存:0}
  fields.forEach((key,i)=>{
    if(['單位成本','安全庫存'].includes(key)&&row[i]?.trim()) data[key]=Number(row[i])
  })
  return Object.keys(data).join(',')+'\n'+Object.values(data).join(',')
}
