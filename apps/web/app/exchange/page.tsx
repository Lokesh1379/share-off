'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import {useEffect,useRef,useState} from 'react'
import '../wallet/wallet.css'
type Card={id:string,title:string,brand:string,category:string,type:string,value:number,minimum:number,cap:number,expiry:string,terms:string,mine?:boolean}
type Trade={id:string,state:string,created:string,outgoing:boolean,give:Card,want:Card}
type Board={offers:Card[],history:Trade[]}
const label=(x:Card)=>x.brand+' · '+x.title+' · '+(x.type==='fixed'?'₹'+x.value:x.value+'%')+' off'
function Details({x}:{x:Card}){
 return <div><strong>{label(x)}</strong><p>{x.category} · Expires {x.expiry} IST</p>
 <p>Minimum ₹{x.minimum}{x.cap?' · Cap ₹'+x.cap:''}</p><p>{x.terms}</p></div>
}
async function request(body?:object,path='/exchanges'){
 const run=()=>fetch('/api/v1/coupons'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 let res=await run()
 if(res.status===401){
   if(!(await fetch('/api/v1/auth/refresh',{method:'POST'})).ok){location.assign('/account');throw Error('Sign in required')}
   res=await run()
 }
 const result=await res.json()
 if(!res.ok)throw Error(result.error||'Please retry.')
 return result
}
export default function Exchange(){
 const {t:translate}=useLanguage()
 const [board,set]=useState<Board>()
 const [busy,wait]=useState(false)
 const [note,tell]=useState('')
 const [mode,tab]=useState('Explore')
 const started=useRef(false)
 async function update(body?:object,path?:string){
   wait(true);tell('')
   try{
     if(body)await request(body,path)
     set(await request())
     if(body){tell('Updated. Completed exchanges appear in your wallet.');tab('Requests')}
   }catch(e){tell((e as Error).message)}
   finally{wait(false);if(body)window.scrollTo(0,0)}
 }
 useEffect(()=>{if(!started.current){started.current=true;void update()}},[])
 const mine=board?.offers.filter(x=>x.mine)||[]
 const offers=board?.offers.filter(x=>mode==='My listings'?x.mine:!x.mine)||[]
 const trades=board?.history.filter(x=>mode==='Requests'?x.state==='pending':x.state!=='pending')||[]
 function choose(target:Card,prior?:Trade){
   const options=mine.filter(x=>x.id!==prior?.want.id)
   if(!options.length)return <a href="/wallet">List {prior?'another':'a'} coupon from your wallet</a>
   return <div className="row"><select aria-label="Your offer" defaultValue="" disabled={busy} onChange={e=>{
     const x=options.find(o=>o.id===e.target.value)
     e.target.value=''
     if(x&&confirm('Offer '+label(x)+' for '+label(target)+'? If they accept, the swap is final.'))void update(prior?{action:'counter',id:prior.id,give:x.id}:{action:'offer',give:x.id,want:target.id})
   }}>
     <option value="" disabled>{prior?'Counter with another coupon':'Choose your offer'}</option>
     {options.map(x=><option key={x.id} value={x.id}>{label(x)} · {x.expiry}</option>)}
   </select></div>
 }
 return <main className="member wallet"><MemberHeader active="exchange"/>
 <div className="banner"><small>{translate('MEMBER EXCHANGES')}</small><h1>{translate('Coupon exchange')}</h1>
 <p>List a transferable coupon from your wallet. A swap is free and final. Only the code and offer details transfer. Private notes, screenshots and links are removed.</p>
 <p>Members confirm eligibility. Check the terms before agreeing. ShareOff cannot verify redemption with merchants.</p></div>
 <div className="row tabs">{['Explore','My listings','Requests','History'].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>tab(m)}>{translate(m)}{m==='Requests'&&board?' · '+board.history.filter(t=>t.state==='pending'&&!t.outgoing).length:''}</button>)}<button disabled={busy} onClick={()=>update()}>{translate('Refresh')}</button></div>
 <p role="status">{note}</p>
 {board&&(mode==='Explore'||mode==='My listings'?<>
 {!offers.length&&<p>No active listings here. <a href="/wallet">{translate('List a coupon')}</a></p>}
 <div className="cards">{offers.map(x=><article key={x.id}>
 <Details x={x}/>
 {x.mine?<button disabled={busy} onClick={()=>confirm('Withdraw this listing and close its requests?')&&update({},'/market/'+x.id+'/withdraw')}>{translate('Withdraw')}</button>:choose(x)}
 </article>)}</div></>:<>
 {!trades.length&&<p>No exchanges here yet.</p>}
 <div className="cards">{trades.map(t=><article key={t.id}>
 <small>{t.outgoing?'Sent':'Received'} · {t.state} · {new Date(t.created).toLocaleDateString('en-IN')}</small>
 <p><a href={'/messages?id='+t.id}>{translate('Messages')}</a></p><h3>{translate('You give')}</h3><Details x={t.outgoing?t.give:t.want}/>
 <h3>{translate('You receive')}</h3><Details x={t.outgoing?t.want:t.give}/>
 {t.state==='pending'&&(t.outgoing?<button disabled={busy} onClick={()=>update({action:'cancel',id:t.id})}>{translate('Cancel request')}</button>:<>
 <div className="row"><button disabled={busy} onClick={()=>confirm('Complete this permanent exchange and close competing offers?')&&update({action:'accept',id:t.id})}>{translate('Accept swap')}</button>
 <button disabled={busy} onClick={()=>update({action:'reject',id:t.id})}>{translate('Reject')}</button></div>
 {choose(t.give,t)}</>)}</article>)}</div></>)}
 </main>
}
