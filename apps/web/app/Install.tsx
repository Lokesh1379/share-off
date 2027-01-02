'use client'
import {useState,useEffect} from 'react'
type Prompt=Event & {prompt:()=>Promise<void>}
export default function Install(){
 const [offer,set]=useState<Prompt>()
 useEffect(()=>{
   if(!('serviceWorker' in navigator))return
   const ready=(e:Event)=>{e.preventDefault();set(e as Prompt)}
   window.addEventListener('beforeinstallprompt',ready)
   navigator.serviceWorker.register('/sw.js').catch(()=>console.warn('Offline fallback unavailable'))
   return ()=>window.removeEventListener('beforeinstallprompt',ready)
 },[])
 return offer?<button style={{position:'fixed',bottom:16,right:16,zIndex:3,padding:12,borderRadius:20,background:'#c3fb7a',color:'#103c31'}} onClick={()=>{void offer.prompt();set(undefined)}}>Install ShareOff</button>:null
}
