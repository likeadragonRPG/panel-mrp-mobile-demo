import {act} from './core.js'
import {seedDemo} from './seed.js'
import {renderApp} from './views.js'

const root=document.querySelector('#app')
const OK={addOrder:'訂單已建立並完成估料',lockQuote:'報價已定稿鎖價',acceptOrder:'已接單：材料表展開並留料',completeOrder:'已報完工',
  reviseBom:'材料表已升版為草稿',confirmBom:'材料表已工程確認',issue:'領料完成',issueKit:'整單領料完成',returnMaterial:'退料完成',
  stocktake:'盤點已過帳',requestMaterial:'已轉請購',requestAllShortage:'缺料已全部轉請購',approveRequest:'已核准並轉為在途採購（示範，未真實下單）',
  cancelRequest:'請購已取消',receive:'到貨已入庫並補留料',trialPlan:'已重新試算，請比較後由主管確認',cancelTrial:'已取消試算',
  confirmPlan:'主管已確認套用排程',revertPlan:'已復原前一版排程'}
let state=seedDemo()
let flash=null

function draw(keepScroll=true){
  const y=scrollY
  root.innerHTML=renderApp(state,location.hash,flash)
  if(keepScroll)scrollTo(0,y)
}
function payloadOf(action,form){
  const data=new FormData(form)
  if(action==='trialPlan')return {hours:Number(data.get('hours')),absent:data.has('absent'),noBackup:data.has('noBackup'),
    rush:data.getAll('rush'),backup:data.getAll('backup')}
  return Object.fromEntries(data)
}
function run(action,payload,confirmText){
  if(confirmText&&!confirm(confirmText))return
  const before=state.orders.length
  try{
    state=act(state,action,payload)
    flash={type:'ok',text:OK[action]||'完成'}
  }catch(err){
    flash={type:'err',text:err.message}
  }
  if(action==='addOrder'&&state.orders.length>before){
    location.hash='#/orders?id='+state.orders.at(-1).id
    return
  }
  draw()
}
root.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b||b.disabled)return
  if(b.dataset.ui==='print')return print()
  if(b.dataset.ui==='reset'){
    if(!confirm('清除本頁全部異動並恢復示範資料？'))return
    state=seedDemo()
    flash={type:'ok',text:'已恢復示範資料'}
    return draw(false)
  }
  if(!b.dataset.act)return
  const {act:action,confirm:confirmText,...payload}=b.dataset
  run(action,payload,confirmText)
})
root.addEventListener('submit',e=>{
  e.preventDefault()
  const action=e.target.dataset.act
  if(action)run(action,payloadOf(action,e.target))
})
addEventListener('hashchange',()=>{
  const keep=flash
  draw(false)
  if(keep)flash=null
})
draw(false)
flash=null
