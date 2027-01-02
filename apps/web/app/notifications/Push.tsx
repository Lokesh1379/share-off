'use client'
import {useState,useEffect} from 'react'
async function request(data?:object){
 const res=await fetch('/api/v1/auth/push',data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'})
 if(!res.ok)throw Error('Sign in again or retry later.')
 return res.json()
}
export default function Push(){
 const [config,set]=useState<{key?:string,enabled:boolean}>()
 const [message,tell]=useState('')
 const [busy,wait]=useState(false)
 useEffect(()=>{
   if(!('PushManager' in window)||!('Notification' in window)||!navigator.serviceWorker)return tell('Push is unavailable in this browser.')
   request().then(set).catch(()=>tell('Push settings unavailable.'))
 },[])
 async function toggle(){
   if(!config)return
   wait(true)
   try{
     if(!config.enabled&&await Notification.requestPermission()!=='granted')throw Error('Allow notifications in your browser settings.')
     const registration=await navigator.serviceWorker.getRegistration()
     if(!registration?.active)throw Error('Reload to activate browser reminders.')
     const manager=registration.pushManager
     const old=await manager.getSubscription()
     if(config.enabled){
       await request({disable:true})
       set({...config,enabled:false})
       await old?.unsubscribe()
     }else{
       const sub=old||await manager.subscribe({userVisibleOnly:true,applicationServerKey:config.key})
       await request(sub.toJSON())
       set({...config,enabled:true})
     }
     tell('Browser preference saved.')
   }catch(e){tell((e as Error).message)}
   finally{wait(false)}
 }
 return <div><hr/><strong>Browser reminders</strong>
 <p>Uses your in-app schedule while signed in on this device.</p>
 {config&&(config.key||config.enabled?<button disabled={busy} type="button" onClick={toggle}>{config.enabled?'Disable push':'Enable push'}</button>:<p>Push delivery is not configured.</p>)}
 <p role="status">{message}</p></div>
}
