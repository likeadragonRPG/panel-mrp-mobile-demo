import {stock,lacks,bomOf,primaryOf,primaryInfo} from './ledger.js'

const skills=['組裝','測試']
const stationLimit=5

// 每張工單的排程條件預設值
export const fresh=(due=3)=>({urgent:false,kits:0,backup:false,trial:false,applied:false,
  due,hours:8,absent:false,noBackup:false})

export function schedule(s,options={}){
  const {urgent=false,kits=0,backup=false,team=skills,hours=8,absent=false,noBackup=false,due=3}=options
  const {shortage}=stock(s),p=primaryInfo(s)
  if(!s.accepted)return {error:'請先接單'}
  if(shortage)return {error:`工單 ${s.id??'01'} 缺${p.name} ${shortage} ${p.unit}，已訂未到不計。`}
  // 材料表上其餘有追蹤的料，缺任何一項都不排
  const lack=lacks(s).find(x=>x.code!==primaryOf(s))
  if(lack)return {error:`工單 ${s.id??'01'} 缺${lack.name} ${lack.shortage} ${lack.unit}，已訂未到不計。`}
  // 每盤每站分鐘數依盤型
  const minutesPerPanel=bomOf(s).minutes??96
  if(urgent && !(kits>=5))return {error:`急單缺 ${5-kits} 套專料，未到貨無法插單。`}

  const workers=[
    {id:'甲',line:'主線',skills:['組裝'],minutes:480},
    {id:'乙',line:'主線',skills:['測試'],minutes:hours*60,off:absent?2:0},
    {id:'丙',line:'備援',skills:['組裝'],minutes:480},
    {id:'丁',line:'備援',skills:noBackup?[]:['測試'],minutes:480}
  ]
  const steps=[]
  const nextShift=new Map()
  // Keep lots intact. Size each to the smaller station/shift capacity.
  function allocate(line,quantity,isRush){
    const crew=skills.map(skill=>workers.find(w=>w.line===line&&team.includes(skill)&&w.skills.includes(skill)))
    if(crew.includes(undefined))return {error:line+'缺合格人員，無法開線。'}
    const limit=Math.min(stationLimit,...crew.map(w=>Math.floor(w.minutes/minutesPerPanel)))
    if(!(limit>=1))return {error:line+'工時不足一盤，請調整班次。'}
    let finish=0
    for(let i=0;i<quantity;i+=limit){
      const count=Math.min(limit,quantity-i)
      let day=1
      for(const [index,w] of crew.entries()){
        const skill=skills[index],station=line+skill
        day=Math.max(day,nextShift.get(station)||1,nextShift.get(w.id)||1)
        if(day===w.off)day++
        steps.push({line,skill,worker:w.id,day,count,isRush,batch:(isRush?'急':'原')+i,
          minutes:count*minutesPerPanel,available:w.minutes})
        nextShift.set(station,day+1)
        nextShift.set(w.id,day+1)
        finish=day++
      }
    }
    return {finish}
  }
  const rush=urgent?allocate(backup?'備援':'主線',5,true):null
  if(rush?.error)return rush
  const original=allocate('主線',s.panels,false)
  if(original.error)return original
  return {steps,finish:original.finish,late:Math.max(0,original.finish-due),
    rushFinish:rush?.finish??null,rushLate:rush?Math.max(0,rush.finish-2):0}
}
