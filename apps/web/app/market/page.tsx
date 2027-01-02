'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import {useEffect,useState} from 'react'
import '../wallet/wallet.css'
type Card={rating?:{average:number,count:number},id:string,title:string,category:string,brand:string,type:string,value:number,minimum:number,cap:number,
 terms:string,expiry:string,visibility:string,mine:boolean,saved?:boolean}
async function request(path:string,body?:object){
 const run=()=>fetch('/api/v1/coupons/market'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 let res=await run()
 if(res.status===401){
   const refresh=await fetch('/api/v1/auth/refresh',{method:'POST'})
   if(refresh.ok)res=await run()
   else throw Error('Sign in, then reopen this page to continue.')
 }
 const result=await res.json()
 if(!res.ok)throw Error(result.error||'Please retry.')
 return result
}
export default function Market(){
 const {t:translate}=useLanguage()
 const [items,set]=useState<Card[]>([])
 const [search,query]=useState('')
 const [category,filter]=useState('')
 const [page,go]=useState(1)
 const [more,next]=useState(false)
 const [message,tell]=useState('')
 const [busy,wait]=useState(false)
 const [version,bump]=useState(0)
 const [loading,load]=useState(true)
 useEffect(()=>{
   let live=true
   load(true)
   const timer=setTimeout(async()=>{
     try{
       const link=location.hash.slice(1)
       const view=new URLSearchParams(location.search).get('view')||'public'
       const data=link?{items:[await request('/'+encodeURIComponent(link)+'/preview',{})],more:false}:
        await request('?'+new URLSearchParams({view,search,category,page:String(page)}))
       if(live){set(data.items);next(data.more)}
     }catch(e){if(live){tell((e as Error).message);set([]);next(false)}}
     finally{if(live)load(false)}
   },180)
   return ()=>{live=false;clearTimeout(timer)}
 },[page,search,category,version])
 async function act(x:Card,action:string){
   if(action==='claim'&&!confirm('Move this coupon into your wallet? Check merchant restrictions before claiming.'))return
   const reason=action==='report'?prompt('What is suspicious about this offer?'):null
   if(action==='report'&&(!reason||reason.trim().length<3))return
   wait(true)
   try{
     await request('/'+x.id+'/'+action,action==='report'?{reason}:action==='save'?{save:!x.saved}:{})
     if(action==='claim'){location.assign('/wallet');return}
     if(action==='withdraw'&&location.hash){location.assign('/market');return}
     tell(action==='report'?'Report submitted.':action==='withdraw'?'Sharing stopped.':x.saved?'Removed from wishlist.':'Saved to wishlist.')
     bump(n=>n+1)
   }catch(e){tell((e as Error).message)}
   finally{wait(false);window.scrollTo(0,0)}
 }
 return <main className="member wallet"><MemberHeader active="market"/>
 <div className="banner"><small>{translate('COMMUNITY MARKETPLACE')}</small><h1>{translate('Free coupons')}</h1>
 <p>Shared by members. Check the terms before claiming. ShareOff cannot confirm whether a code still works.</p></div>
 <nav className="row filters"><a href="/market">{translate('Explore')}</a><a href="/market?view=saved">{translate('Wishlist')}</a><a href="/market?view=mine">{translate('My listings')}</a><a href="/sandbox">{translate('Test checkout ↗')}</a></nav>
 <div className="row tools"><input aria-label="Search" placeholder="Search brand, title or category" maxLength={80} value={search} onChange={e=>{query(e.target.value);go(1)}}/>
 <input aria-label={translate('Category')} placeholder="Exact category" maxLength={50} value={category} onChange={e=>{filter(e.target.value);go(1)}}/></div>
 <p role="status">{message}</p>
 {loading?<p>Loading offers…</p>:!items.length?<p>No matching offers. <a href="/wallet">{translate('Share from your wallet')}</a></p>:
 <div className="cards">{items.map(x=><article key={x.id}>
 <small>{x.brand} · {x.category} · {x.visibility}</small>
 <h2>{x.type==='fixed'?'₹':''}{x.value}{x.type==='percent'?'%':''} off</h2>
 <strong>{x.title}</strong><p>{x.rating?x.rating.average+" ★ · "+x.rating.count+" exchange reviews":"No exchange reviews yet"}</p>
 <p>Minimum ₹{x.minimum}{x.cap?' · Maximum discount ₹'+x.cap:''}</p>
 <p>Expires {x.expiry} IST</p><p>{x.terms}</p>
 <div className="row">{x.mine?<>{x.visibility==='private'&&<button onClick={async()=>{
 const url=location.origin+'/market#'+x.id
 try{await navigator.clipboard.writeText(url);tell('Private link copied.')}catch{prompt('Copy private link',url)}
 }}>{translate('Copy private link')}</button>}
 <button disabled={busy} onClick={()=>act(x,'withdraw')}>{translate('Stop sharing')}</button></>:
 <><button disabled={busy} onClick={()=>act(x,'claim')}>{translate('Claim free')}</button>
 {x.visibility==='public'&&<button disabled={busy} onClick={()=>act(x,'save')}>{x.saved?'Remove from wishlist':'Save'}</button>}
 <button disabled={busy} onClick={()=>act(x,'report')}>{translate('Report')}</button></>}</div>
 </article>)}</div>}
 {(more||page>1)&&<div className="row"><button disabled={page===1} onClick={()=>go(page-1)}>{translate('Previous')}</button>{page}<button disabled={!more} onClick={()=>go(page+1)}>{translate('Next')}</button></div>}
 </main>
}
