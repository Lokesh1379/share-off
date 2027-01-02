'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import Script from 'next/script'
import {useEffect,useRef,useState} from 'react'
import '../wallet/wallet.css'
type Offer={id:string,title:string,amount:number,mine:boolean,available:boolean}
type Order={id:string,title:string,amount:number,created:string,until:string,provider?:string,
  selling:boolean,fee:number,net:number,state:string,code?:string}
type Data={enabled:boolean,key:string,bps:number,items:Offer[],orders:Order[]}
type Checkout=new(options:Record<string,unknown>)=>{open:()=>void}
const money=(n:number)=>(n/100).toLocaleString('en-IN',{style:'currency',currency:'INR'})
async function request(path='',body?:object){
 const run=()=>fetch('/api/v1/auth/sandbox'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 let res=await run()
 if(res.status===401){
   if(!(await fetch('/api/v1/auth/refresh',{method:'POST'})).ok){location.assign('/account');throw Error('Sign in required')}
   res=await run()
 }
 const data=await res.json()
 if(!res.ok)throw Error(data.error||'Please retry.')
 return data
}
export default function Sandbox(){
 const {t:translate}=useLanguage()
 const [data,set]=useState<Data>()
 const [busy,wait]=useState(false)
 const [message,tell]=useState('')
 const [ready,loaded]=useState(false)
 const started=useRef(false)
 async function run(fn:()=>Promise<void>){
   wait(true);tell('')
   try{await fn();set(await request())}
   catch(e){tell((e as Error).message)}
   finally{wait(false)}
 }
 const refresh=()=>run(async()=>{})
 useEffect(()=>{if(!started.current){started.current=true;void refresh()}},[])
 function check(id:string,body:object={sync:true}){
   void run(async()=>{
     const {state}=await request('/'+id+'/check',body)
     tell(state==='held'?'Test payment verified. See purchases below.':state==='review'?'Late payment flagged for review.':'Status: '+state)
   })
 }
 function pay(order:{id:string,provider?:string,amount:number}){
   const Razorpay=(window as Window & {Razorpay?:Checkout}).Razorpay
   if(!Razorpay||!order.provider||!data?.enabled)throw Error('Checkout unavailable. Refresh to resume your order.')
   new Razorpay({key:data.key,order_id:order.provider,amount:order.amount,currency:'INR',
     name:'ShareOff · Test only',description:'Demo coupon · no cash value',
     handler:(proof:object)=>check(order.id,proof),modal:{ondismiss:refresh}}).open()
 }
 const sales=data?.orders?.filter(o=>o.selling&&o.state==='held')||[]
 return <main className="wallet member">
   <MemberHeader active="sandbox"/><a href="/console">{translate('Business console')}</a>
   <h1>{translate('Test checkout')}</h1><a href="/cases">Review my disputes</a>
   <p>Sandbox only. Use Razorpay test details. All codes are fictional. No money moves and no payouts are available.</p>
   <p role="status">{message}</p>
   <button disabled={busy} onClick={refresh}>{translate('Refresh orders')}</button>
   {data&&!data.enabled&&<p>Checkout is disabled. The API needs Razorpay test credentials.</p>}
   {data?.enabled&&<>
     <Script src="https://checkout.razorpay.com/v1/checkout.js" onReady={()=>loaded(true)} onError={()=>tell('Checkout could not load.')}/>
     <h3>Create a demo offer</h3>
     <form onSubmit={e=>{
       e.preventDefault()
       const values=new FormData(e.currentTarget)
       void run(async()=>{await request('',{title:values.get('title'),amount:Math.round(Number(values.get('price'))*100)});tell('Offer published. Sign in with a second account to buy it.')})
     }}>
       <label>Sample category<select name="title">{['Grocery','Travel','Fashion','Electronics','Food'].map(x=><option key={x}>{x}</option>)}</select></label>
       <label>Price in INR · {data.bps/100}% commission<input name="price" type="number" min="5" max="10000" step="0.01" defaultValue="50" required/></label>
       <button disabled={busy}>List demo coupon</button>
     </form>
     <h3>Available offers</h3>
     <div className="cards">{data.items.filter(x=>x.available).map(x=><article key={x.id}>
       <small>{x.title} · DEMO</small><h2>{money(x.amount)}</h2>
       {x.mine?'Your offer':<button disabled={!ready||busy} onClick={()=>run(async()=>pay(await request('/'+x.id+'/reserve',{})))}>Reserve for 10 min and test payment</button>}
     </article>)}</div>
     <h3>{translate('Orders and sales')}</h3>
     <p>Simulated seller earnings on hold · {money(sales.reduce((sum,o)=>sum+o.net,0))} across displayed sales</p>
     <div className="cards">{data.orders.map(o=><article key={o.id}>
       <small>{o.selling?'Sale':'Purchase'} · {o.state.replaceAll('_',' ')}</small>
       <p><a href={'/messages?id='+o.id}>{translate('Messages')}</a></p>{!o.selling&&['held','review','refund_requested'].includes(o.state)&&<p><a href={'/cases?thread='+o.id}>Open refund case</a></p>}<h3>{o.title} · {money(o.amount)}</h3>
       <p>{new Date(o.created).toLocaleString('en-IN')}</p>
       {o.selling&&<p>Fee {money(o.fee)} · Net {money(o.net)}</p>}
       {o.code&&<code>{o.code}</code>}
       {!o.selling&&o.state==='pending'&&<p>Reserved until {new Date(o.until).toLocaleTimeString('en-IN')}</p>}
       <div className="row">
       {!o.selling&&o.state==='pending'&&<button disabled={busy||!ready} onClick={()=>run(async()=>pay(o))}>Resume checkout</button>}
       {!o.selling&&['pending','expired'].includes(o.state)&&o.provider&&<button disabled={busy} onClick={()=>check(o.id)}>{translate('Check payment')}</button>}
       {!o.selling&&['held','review'].includes(o.state)&&<button disabled={busy} onClick={()=>run(async()=>{
         await request('/'+o.id+'/refund',{});tell('Request recorded for review. No refund was issued.')
       })}>Request refund review</button>}
       </div>
     </article>)}</div>
   </>}
 </main>
}
