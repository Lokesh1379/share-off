'use client'
import Push from './Push'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import '../workspace.css'
import {useState,useEffect,useRef} from 'react'
import './notifications.css'

type Settings={days:number[],inbox:boolean,email:boolean,time:string}
type Inbox={preferences:Settings,emailAvailable:boolean,unread:number,
  items:{_id:string,read:boolean,title:string,expiry:string,created:string,days:number}[]}
async function request(path='',body?:object){
  const run=()=>fetch('/api/v1/auth/notifications'+path,body?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  }:{cache:'no-store'})
  let res=await run()
  if(res.status===401){
    const renew=await fetch('/api/v1/auth/refresh',{method:'POST'})
    if(!renew.ok){location.replace('/account');throw Error('Please sign in again.')}
    res=await run()
  }
  if(!res.ok)throw Error('Could not update reminders. Please retry.')
  return res.json()
}
export default function Notifications(){
 const {t:translate}=useLanguage()
  const [unread,filter]=useState(false)
  const [data,setData]=useState<Inbox>()
  const [settings,set]=useState<Settings>()
  const [message,tell]=useState('')
  const [busy,wait]=useState(false)
  const started=useRef(false)
  async function update(path='',body?:object){
    wait(true);tell('')
    try{
      if(path)await request(path,body)
      const result:Inbox=await request()
      setData(result)
      if(!path || path==='/preferences')set(result.preferences)
      if(path==='/preferences')tell('Reminder preferences saved.')
    }catch(e){tell((e as Error).message)}
    finally{wait(false)}
  }
  useEffect(()=>{if(!started.current){started.current=true;void update()}},[])
  return <main className="member workspace notifications"><MemberHeader active="notifications"/>
    <div className="banner"><small>{translate('COUPON EXPIRY')}</small><h1>{translate('Reminders')}</h1><p>{data?data.preferences.time+' IST · '+(data.preferences.days.length&&(data.preferences.inbox||data.preferences.email)?'Schedule active':'Reminders paused'):'Manage your expiry alerts.'}</p></div>
    <p role="status">{message}</p>
    {!data||!settings?busy?'Loading…':<button onClick={()=>update()}>Reload</button>:
    <div className="columns">
      <div>
        <div className="bar"><strong>{data.unread} unread</strong><button aria-pressed={unread} onClick={()=>filter(!unread)}>{translate(unread?'Show all':'Unread only')}</button>
          <button disabled={busy||!data.unread} onClick={()=>update('/read',{id:'all'})}>{translate('Mark all read')}</button>
        </div>
        {!data.items.length&&<p>Your reminders will appear here as coupons approach expiry.</p>}
        {unread&&data.items.length>0&&!data.items.some(x=>!x.read)&&<p>No unread reminders in this view.</p>}
        {data.items.filter(x=>!unread||!x.read).map(x=><div className="notice" key={x._id} data-read={x.read}>
          <small>{new Date(x.created).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})} · {x.days?x.days+' day'+(x.days===1?'':'s')+' before expiry':'Expiry day'}</small>
          <h3>{x.title}</h3>
          <div className="bar"><span>Expiry · {x.expiry}</span>
          {!x.read&&<button disabled={busy} onClick={()=>update('/read',{id:x._id})}>{translate('Mark read')}</button>}</div>
        </div>)}
        {data.items.length===50&&<small>Showing the latest 50 reminders</small>}
      </div>
      <form onSubmit={e=>{e.preventDefault();void update('/preferences',settings)}}>
        <h2>{translate('Reminder settings')}</h2>
        <fieldset disabled={busy}><legend>{translate('Notify me')}</legend>
        {[7,3,1,0].map(d=><label key={d}><input type="checkbox" checked={settings.days.includes(d)}
          onChange={e=>set({...settings,days:e.target.checked?[...settings.days,d]:settings.days.filter(n=>n!==d)})}/>
          {d?d+' day'+(d===1?'':'s')+' before':'On the expiry date'}</label>)}
        <label>Time (IST) <input type="time" required value={settings.time} onChange={e=>set({...settings,time:e.target.value})}/></label>
        <hr/>
        <label><input type="checkbox" checked={settings.inbox} onChange={e=>set({...settings,inbox:e.target.checked})}/>{translate('In-app inbox')}</label>
        <label><input type="checkbox" checked={settings.email} disabled={!data.emailAvailable&&!settings.email}
          onChange={e=>set({...settings,email:e.target.checked})}/>{translate('Email')}</label>
        {!data.emailAvailable&&<p>Email requires a verified address and a configured email service.</p>}
        {(!settings.days.length||(!settings.email&&!settings.inbox))&&<p>These settings pause reminders.</p>}
        <button>{translate('Save preferences')}</button>
        </fieldset><Push/>
      </form>
    </div>}
  </main>
}
