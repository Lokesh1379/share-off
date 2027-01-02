'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import '../workspace.css'
import {useState,useEffect,useRef} from 'react'
import '../wallet/wallet.css'
type Item={id:string,thread:string,kind:string,reason:string,state:string,decision?:string,hasImage:boolean,
 review?:boolean,score:number,reporters:number,upheld:number,restricted:boolean}
type Log={caseId:string,actor:string,created:string,action:string,reason:string}
async function request(path='',body?:object){
 const send=()=>fetch('/api/v1/auth/cases'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 let res=await send()
 if(res.status===401){
   if(!(await fetch('/api/v1/auth/refresh',{method:'POST'})).ok){location.assign('/account');throw Error('Sign in required')}
   res=await send()
 }
 const result=await res.json()
 if(!res.ok)throw Error(result.error||'Please retry.')
 return result
}
export default function Cases(){
 const {t:translate}=useLanguage()
 const [filter,choose]=useState('all')
 const [board,set]=useState<{items:Item[],audit:Log[]}>()
 const [thread,select]=useState('')
 const [busy,wait]=useState(false)
 const [message,tell]=useState('')
 const started=useRef(false)
 async function update(path='',body?:object){
   wait(true);tell('')
   try{
     if(body)await request(path,body)
     set(await request())
     if(body)tell('Case updated.')
   }catch(e){tell((e as Error).message)}
   finally{wait(false)}
 }
 useEffect(()=>{if(!started.current){started.current=true;select(new URLSearchParams(location.search).get('thread')||'');void update()}},[])
 return <main className="member workspace wallet"><MemberHeader active="cases"/>
 <div className="banner"><small>{translate('RESOLUTION CENTRE')}</small><h1>{translate('Disputes')}</h1>
 <p>Open a case from a completed exchange conversation or sandbox purchase. Sandbox decisions move no money.</p><div className="jump"><a href="/messages">Conversations →</a><a href="/sandbox">Test orders →</a></div></div>
 <p role="status">{message}</p>
 {board&&thread&&!board.items.some(x=>x.thread===thread)&&<form onSubmit={async e=>{
   e.preventDefault()
   const data=new FormData(e.currentTarget)
   const file=data.get('file') as File
   if(file.size>2097152)return tell('Choose an image under 2 MiB.')
   const submit=(image?:string)=>void update('',{thread,reason:data.get('reason'),image})
   if(!file.size)return submit()
   const reader=new FileReader()
   reader.onload=()=>submit(String(reader.result))
   reader.onerror=()=>tell('Unable to open image.')
   reader.readAsDataURL(file)
 }}>
 <label>{translate('What went wrong?')}<textarea name="reason" required minLength={5} maxLength={1000}/></label>
 <label>Optional screenshot (2 MiB). Remove codes and sensitive details first.<input name="file" type="file" accept="image/png,image/jpeg,image/webp"/></label>
 <button disabled={busy}>{translate('Submit for review')}</button></form>}
 <div className="row tabs">{['all','open','upheld','dismissed'].map(state=><button key={state} aria-pressed={filter===state} onClick={()=>choose(state)}>{state} · {board?.items.filter(x=>state==='all'||x.state===state).length||0}</button>)}<button disabled={busy} onClick={()=>update()}>{translate('Refresh cases')}</button></div>
 {board&&filter!=='all'&&!board.items.some(x=>x.state===filter)&&<p>No {filter} cases.</p>}
 {board&&!board.items.length&&<p>No cases yet.</p>}
 <div className="stack">{board?.items.filter(x=>filter==='all'||x.state===filter).map(x=><article key={x.id}>
 <strong>{x.kind} · {x.state}</strong><p>Case {x.id}</p><p>{x.reason}</p>
 {x.hasImage&&<a target="_blank" rel="noreferrer" href={'/api/v1/auth/cases/'+x.id+'/image'}>{translate('View private evidence')}</a>}
 {x.decision&&<p>Decision · {x.decision}</p>}
 {x.review&&<>
 <p>Review priority {x.score}/100 · {x.reporters} distinct reporters in 30 days · {x.upheld} upheld cases</p>
 <div className="row">{(x.state==='open'?['upheld','dismissed']:x.state==='upheld'?[x.restricted?'restore':'restrict']:[]).map(action=><button key={action} disabled={busy} onClick={()=>{
 const reason=prompt('Reason for '+action+' (5–1000 characters). Case decisions are visible to the submitter.')
 if(reason)void update('/'+x.id,{action,reason})
 }}>{action==='upheld'?'Uphold case':action==='dismissed'?'Dismiss case':action==='restore'?'Restore trading':'Restrict trading'}</button>)}</div>
 </>}</article>)}</div>
 {board?.audit.map(x=><details key={x.caseId+x.created}><summary>{new Date(x.created).toLocaleString()} · {x.action}</summary>
 <p style={{overflowWrap:'anywhere'}}>Case {x.caseId} · Moderator {x.actor} · {x.reason}</p></details>)}
 </main>
}
