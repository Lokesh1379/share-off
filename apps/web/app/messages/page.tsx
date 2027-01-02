'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import '../workspace.css'
import {useState,useEffect,useRef} from 'react'
import {io} from 'socket.io-client'
import './messages.css'

type Thread={id:string,name:string,title:string,kind:string,eligible:boolean,unread:number,rating?:{average:number,count:number}}
type Inbox={threads:Thread[],blocked?:boolean,mine?:boolean,
  messages?:{id:string,mine:boolean,text:string,created:string,read:boolean}[],
  feedback?:{mine:boolean,stars:number,text:string}[]}
let renewal:Promise<Response>|undefined
async function request(path:string,body?:object){
 const send=()=>fetch('/api/v1/auth/inbox'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 let res=await send()
 if(res.status===401){
   renewal??=fetch('/api/v1/auth/refresh',{method:'POST'}).finally(()=>{renewal=undefined})
   if(!(await renewal).ok){location.replace('/account');throw Error('Please sign in.')}
   res=await send()
 }
 const data=await res.json()
 if(!res.ok)throw Error(data.error||'Unable to load messages.')
 return data
}
export default function Messages(){
 const {t:translate}=useLanguage()
 const [query,search]=useState('')
 const [id,select]=useState('')
 const [box,set]=useState<Inbox>({threads:[]})
 const [notice,tell]=useState('')
 const [busy,wait]=useState(false)
 const [online,live]=useState(false)
 const [draft,write]=useState('')
 const [version,bump]=useState(0)
 const log=useRef<HTMLDivElement>(null)
 const thread=box.threads.find(t=>t.id===id)
 useEffect(()=>{select(new URLSearchParams(location.search).get('id')||'')},[])
 useEffect(()=>{
   const socket=io({path:'/api/v1/events',addTrailingSlash:false,transports:['polling']})
   const reload=()=>bump(n=>n+1)
   socket.on('connect',()=>{live(true);reload()})
   socket.on('inbox-changed',reload)
   socket.on('disconnect',()=>live(false))
   const timer=setInterval(()=>{if(!socket.connected&&!document.hidden){reload();socket.connect()}},30000)
   document.addEventListener('visibilitychange',reload)
   return ()=>{clearInterval(timer);socket.close();document.removeEventListener('visibilitychange',reload)}
 },[])
 useEffect(()=>{
   let active=true
   const timer=setTimeout(async()=>{
     try{
       const data:Inbox=await request(id?'?id='+encodeURIComponent(id):'')
       if(!active)return
       set(data)
       const ids=data.messages?.filter(m=>!m.mine&&!m.read).map(m=>m.id)
       if(ids?.length&&!document.hidden)await request('/'+id,{type:'read',ids})
     }catch(e){if(active)tell((e as Error).message)}
   },120)
   return ()=>{active=false;clearTimeout(timer)}
 },[id,version])
 useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[box.messages?.at(-1)?.id])
 async function act(type:string,values:object={}){
   wait(true);tell('')
   try{
     await request('/'+id,{type,...values})
     if(type==='send')write('')
     if(type==='report')tell('Report submitted for review.')
     bump(n=>n+1)
   }catch(e){tell((e as Error).message)}
   finally{wait(false)}
 }
 const threads=box.threads.filter(t=>[t.title,t.name,t.kind].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return <main className="member workspace messages"><MemberHeader active="messages"/>
 <div className="banner"><small>{translate('CONVERSATIONS')}</small><h1>{translate('Messages')}</h1>
 <p>{box.threads.reduce((n,t)=>n+t.unread,0)} unread · {online?'Connected':'Checking periodically'}</p></div>
 <p role="status">{notice}</p>
 <div className="inbox">
 <aside><input className="lookup" type="search" aria-label={translate('Search conversations')} placeholder={translate('Search conversations')} value={query} onChange={e=>search(e.target.value)}/>
 {box.threads.length>0&&!threads.length&&<p>No matching conversations.</p>}{!box.threads.length&&<p>Your exchanges and test orders will appear here.</p>}
 {threads.map(t=><button disabled={busy} key={t.id} aria-pressed={id===t.id} onClick={()=>{
   if(t.id===id)return
   history.replaceState(null,'','/messages?id='+t.id);select(t.id);write('');tell('');set({threads:box.threads})
 }}><strong>{t.name} {t.unread>0?' · '+t.unread+' new':''}</strong><br/>{t.title}<br/><small>{t.kind}</small></button>)}</aside>
 <div className="chat" key={id}>{!thread?<p>Select a conversation to see messages.</p>:<>
 <strong>{thread.name}</strong> · {thread.rating?thread.rating.average+' ★ ('+thread.rating.count+' exchange reviews)':'No exchange reviews'}
 <p>{thread.title}</p><a href={'/cases?thread='+id}>{translate('Disputes and evidence')}</a>
 <div className="actions">
 <button disabled={busy} onClick={()=>act(box.mine?'unblock':'block')}>{box.mine?'Unblock':'Block messages'}</button>
 <button disabled={busy} onClick={()=>{const reason=prompt('Describe what happened (3–500 characters)');if(reason)void act('report',{reason})}}>{translate('Report member')}</button>
 </div>
 <div className="log" ref={log} role="log">
 {box.messages?.map(m=><div key={m.id} className={m.mine?'bubble own':'bubble'}>{m.text}
 <small>{new Date(m.created).toLocaleString('en-IN')}{m.mine&&m.read?' · Read':''}</small></div>)}
 </div>
 {box.blocked?<p>Messaging is disabled between these accounts.</p>:<form onSubmit={e=>{e.preventDefault();void act('send',{text:draft})}}>
 <textarea required maxLength={1500} aria-label="Message" placeholder={translate('Write a message')} value={draft} onChange={e=>write(e.target.value)}/>
 <button disabled={busy||!draft.trim()}>{translate('Send')}</button></form>}
 <p>Keep coupon codes, OTPs and payment details private.</p>
 {box.feedback?.map(x=><p key={String(x.mine)}>{x.mine?'Your review':thread.name} · {x.stars} ★ {x.text}</p>)}
 {thread.eligible&&!box.feedback?.some(x=>x.mine)&&<form onSubmit={e=>{
   e.preventDefault();const data=new FormData(e.currentTarget)
   void act('review',{stars:Number(data.get('stars')),text:String(data.get('text'))})
 }}>
 <label>Rate this exchange <select name="stars" required defaultValue=""><option value="">{translate('Choose rating')}</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} ★</option>)}</select></label>
 <textarea name="text" maxLength={500} placeholder="Optional feedback for this member" aria-label="Review"/>
 <button disabled={busy}>{translate('Submit final review')}</button></form>}
 </>}</div></div></main>
}
