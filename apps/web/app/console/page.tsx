'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import '../workspace.css'
import {useState,useEffect,useRef} from 'react'
import {platform} from '../platform'
import '../wallet/wallet.css'
import './console.css'
type Person={_id:string,name:string,status:string,role:string,restricted:boolean}
type Board={admin:boolean,account?:Person,metrics:Record<string,number>,users:Person[],merchants:Person[],
 offers:{_id:string,title:string,brand:string,category:string,url:string,terms:string,expiry:string,status:string,sponsored:boolean,clicks:number,report?:{total:number,count:number}}[],
 listings:{title:string,listing:{id:string,hidden:boolean}}[],reports:{id:string,reason:string}[],flags:{subject:string,reason:string}[],
 audit:{actor:string,id:string,action:string,created:string}[]}
export default function ConsolePage(){
 const {t:translate}=useLanguage()
 const [query,search]=useState('')
 const matches=(...fields:string[])=>fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
 const [data,set]=useState<Board>()
 const [message,tell]=useState('')
 const [busy,wait]=useState(false)
 const started=useRef(false)
 async function run(action?:string,id?:string,extra?:object){
   wait(true);tell('')
   try{
     if(action)await platform('console',{action,id,...extra})
     set(await platform('console'))
     if(action)tell('Changes saved.')
   }catch(e){tell((e as Error).message)}
   finally{wait(false)}
 }
 useEffect(()=>{if(!started.current){started.current=true;void run()}},[])
 function button(label:string,action:string,id:string){
   return <button disabled={busy} onClick={()=>{if(confirm(label+'?'))void run(action,id)}}>{label}</button>
 }
 return <main className="member workspace wallet console"><MemberHeader active="console"/>
 <div className="banner"><small>{translate('PLATFORM TOOLS')}</small><h1>{translate(data?.admin?'Admin dashboard':'Merchant console')}</h1><div className="jump"><a href="/cases">Disputes →</a><a href="/deals">Published deals →</a></div></div>
 <p role="status">{message}</p>
 {data?.admin&&<div className="metrics">{Object.entries(data.metrics).map(([key,value])=><div key={key}><strong>{value}</strong>{key.replace(/([A-Z])/g,' $1')}</div>)}</div>}
 {data&&!data.admin&&(!data.account?<form onSubmit={e=>{e.preventDefault();void run('apply',undefined,{name:new FormData(e.currentTarget).get('name')})}}>
 <label>{translate('Business name')}<input name="name" required minLength={2} maxLength={100}/></label><button disabled={busy}>{translate('Apply for merchant access')}</button></form>:<p>{data.account.name} · {data.account.status}</p>)}
 {(data?.admin||data?.account?.status==='approved')&&<details><summary>{translate('Submit a deal')}</summary>
 <form onSubmit={e=>{e.preventDefault();const values=new FormData(e.currentTarget);void run('submit',undefined,{item:{...Object.fromEntries(values),sponsored:values.has('sponsored')}})}}>
 {['title','brand','category','terms','url','expiry'].map(k=><label key={k}>{k==='url'?'HTTPS destination':k}<input name={k} required type={k==='url'?'url':k==='expiry'?'date':'text'} maxLength={k==='terms'?1000:k==='url'?2048:100}/></label>)}
 <label><input type="checkbox" name="sponsored"/> Sponsored</label><button disabled={busy}>{translate('Submit for review')}</button></form></details>}
 <input type="search" className="lookup" value={query} onChange={e=>search(e.target.value)} aria-label="Search console" placeholder={data?.admin?'Search loaded deals, members and merchants':'Search your deals'}/>
 <details open><summary>Deals and affiliate performance</summary>
 {data&&!data.offers.some(x=>matches(x.title,x.brand,x.category,x.status))&&<p>No matching deals.</p>}
 {data?.offers.filter(x=>matches(x.title,x.brand,x.category,x.status)).map(x=><div className="entry" key={x._id}>
 <strong>{x.title} · {x.status}</strong><p>{x.brand} · {x.category} · {x.expiry} {x.sponsored?'· Sponsored':''}</p>
 <p>{x.terms}</p><code>{x.url}</code>
 <p>{x.clicks} clicks · {x.report?.count||0} reported conversions · ₹{((x.report?.total||0)/100).toFixed(2)} commission</p>
 {data.admin&&<div className="row tools">{x.status==='published'?button('Archive','archive',x._id):button('Publish','publish',x._id)}
 <button disabled={busy} onClick={()=>{
 const reference=prompt('Unique affiliate network and transaction reference')
 if(!reference)return
 const amount=prompt('Reported commission in INR')
 if(amount&&/^\d+(\.\d{1,2})?$/.test(amount))void run('conversion',x._id,{reference,paise:Math.round(Number(amount)*100)})
 }}>Record conversion</button></div>}</div>)}</details>
 {data?.admin&&<>
 <details><summary>{translate('Merchant applications')}</summary>{data.merchants.filter(x=>matches(x.name,x.status)).map(m=><div className="row" key={m._id}>{m.name} · {m.status}
 {m.status!=='approved'&&button('Approve','approve',m._id)}{m.status!=='rejected'&&button('Reject and archive deals','reject',m._id)}</div>)}</details>
 <details><summary>Members and premium access</summary><p>Complimentary access enables favourite brand filters. No payment is collected.</p>
 {data.users.filter(x=>matches(x.name,x._id,x.role)).map(x=><div className="entry" key={x._id}>{x.name} · {x.role} {x.restricted?'· Restricted':''}<p>{x._id}</p>
 <div className="row tools">{button('Grant 30 days','grant',x._id)}{button('Revoke premium','revoke',x._id)}</div></div>)}</details>
 <details><summary>Listing and member reports</summary>
 {data.flags.map((x,i)=><p key={i}>Member {x.subject} · {x.reason}</p>)}
 {data.reports.map((x,i)=><p key={i}>Listing {x.id} · {x.reason}</p>)}
 {data.listings.map(x=><div className="entry" key={x.listing.id}>{x.title}<p>{x.listing.id}</p>
 {x.listing.hidden?button('Restore','restore',x.listing.id):button('Hide','hide',x.listing.id)}</div>)}</details>
 <details><summary>Recent admin actions</summary>{data.audit.map((x,i)=><p key={i}>{new Date(x.created).toLocaleString()} · {x.action} · {x.id} by {x.actor}</p>)}</details>
 </>}</main>
}
