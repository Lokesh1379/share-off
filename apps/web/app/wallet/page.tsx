'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import {useState,useEffect,FormEvent} from 'react'
import './wallet.css'

type Coupon={received?:boolean,listing?:{id:string,visibility:string},id:string,title:string,brand:string,category:string,code:string,type:string,value:number,minimum:number,cap:number,start:string,expiry:string,terms:string,notes:string,url:string,status:string,redeemed?:string,hasImage:boolean}
type Data={items:Coupon[],brands:string[],categories:string[],total:number,found:number,counts:Record<string,number>}
const root='/api/v1/coupons'
const date=(s:string)=>new Date(s+'T00:00:00+05:30').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})
let refreshing:Promise<Response>|undefined
async function api(path:string,method='GET',body?:object){
 const send=()=>fetch(root+path,{method,cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
 let response=await send()
 if(response.status===401){
   refreshing??=fetch('/api/v1/auth/refresh',{method:'POST'}).finally(()=>{refreshing=undefined})
   if((await refreshing).ok)response=await send()
 }
 if(response.status===401){location.replace('/account');throw Error('Please sign in.')}
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Please retry.')
 return result
}
const states=['Active','Expiring soon','Upcoming','Redeemed','Expired']
const initial={search:'',brand:'',category:'',state:'',sort:'asc',page:'1'}
export default function Wallet(){
 const {t:translate}=useLanguage()
 const [filters,setFilters]=useState(initial)
 const [data,setData]=useState<Data>()
 const [editing,edit]=useState<Coupon|null|undefined>()
 const [list,setList]=useState(false)
 const [note,tell]=useState('')
 const [busy,setBusy]=useState(false)
 const [revision,bump]=useState(0)
 const [photo,show]=useState('')
 function change(key:string,value:string){setFilters(old=>({...old,page:'1',[key]:value}))}
 useEffect(()=>{
   let live=true
   const timer=setTimeout(()=>{api('?'+new URLSearchParams(filters)).then(d=>{if(live)setData(d)}).catch(e=>{if(live)tell(e.message)})},180)
   return ()=>{live=false;clearTimeout(timer)}
 },[filters,revision])
 async function mutate(path:string,method:string,body?:object){
   setBusy(true);tell('')
   try{await api(path,method,body);edit(undefined);show('');setFilters(initial);bump(n=>n+1)}
   catch(e){tell((e as Error).message)}
   finally{setBusy(false)}
 }
 async function share(x:Coupon,visibility:string){
   if(!confirm('I confirm this unused coupon is transferable under the merchant terms. List for '+(visibility==='exchange'?'exchange only (both parties must agree)':visibility==='public'?'free public claiming':'the first signed-in person with the link')+'? Title, brand, category, terms and discount details will be visible. Remove personal information first. When exchanged or claimed, your notes, screenshot and URL will be permanently removed.'))return
   setBusy(true)
   try{
     await api('/'+x.id+'/share','POST',{visibility,transferable:true})
     location.assign(visibility==='exchange'?'/exchange':'/market?view=mine')
   }catch(e){tell((e as Error).message);window.scrollTo(0,0);setBusy(false)}
 }
 async function save(e:FormEvent<HTMLFormElement>){
   e.preventDefault()
   const form=new FormData(e.currentTarget)
   const file=form.get('image') as File
   form.delete('image')
   const remove=form.has('remove');form.delete('remove')
   if(file.size>2097152)return tell('Choose an image under 2 MiB.')
   let image=remove?'':undefined
   if(file.size){
     try{image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)})}
     catch{return tell('Could not read that image.')}
   }
   await mutate(editing?'/'+editing.id:'',editing?'PUT':'POST',{...Object.fromEntries(form),image,value:Number(form.get('value')),minimum:Number(form.get('minimum')),cap:Number(form.get('cap'))})
 }
 const page=Number(filters.page)
 return <main className="member wallet"><MemberHeader active="wallet"/>
 <div className="row banner"><div><small>{translate('PERSONAL WALLET')}</small><h1>{translate(editing===undefined?'My wallet':editing?'Edit coupon':'Add coupon')}</h1>{editing===undefined&&data&&<a href="/notifications">{data.total} saved · {data.counts['Expiring soon']||0} expiring soon · Manage reminders →</a>}</div>
 <button disabled={busy} onClick={()=>{tell('');edit(editing===undefined?null:undefined)}}>{editing===undefined?'+ '+translate('Add coupon'):translate('Cancel')}</button></div>
 <p role="status">{note}</p>
 {editing!==undefined?<form onSubmit={save}>
 {(['title','brand','category','code'] as const).map(k=><label key={k}>{translate(k[0].toUpperCase()+k.slice(1))}<input required name={k} maxLength={k==='code'?256:k==='title'?100:k==='brand'?80:50} defaultValue={editing?.[k]}/></label>)}
 <label>{translate('Discount type')}<select name="type" defaultValue={editing?.type}><option value="percent">{translate('Percentage')}</option><option value="fixed">{translate('Amount (₹)')}</option></select></label>
 {(['value','minimum','cap'] as const).map(k=><label key={k}>{k==='value'?'Discount value':k==='minimum'?'Minimum spend (₹)':'Maximum discount (₹, 0 for none)'}<input type="number" name={k} required step="0.01" min={k==='value'?0.01:0} defaultValue={editing?.[k]??(k==='value'?'':0)}/></label>)}
 {(['start','expiry'] as const).map(k=><label key={k}>{k} date (IST)<input required type="date" name={k} defaultValue={editing?.[k]}/></label>)}
 <label>{translate('Merchant link (HTTPS)')}<input name="url" type="url" pattern="https://.*" defaultValue={editing?.url}/></label>
 <label>{translate('Screenshot · up to 2 MiB')}<input type="file" name="image" accept="image/png,image/jpeg,image/webp"/></label>
 {editing?.hasImage&&<label><input type="checkbox" name="remove"/> Remove screenshot</label>}
 {(['terms','notes'] as const).map(k=><label key={k}>{translate(k[0].toUpperCase()+k.slice(1))}<textarea name={k} defaultValue={editing?.[k]}/></label>)}
 <button disabled={busy}>{translate('Save coupon')}</button></form>:data?<><div className="row tabs">
 {['',...states].map(s=><button key={s} aria-pressed={filters.state===s} onClick={()=>change('state',s)}>{translate(s||'All')} · {s?data.counts[s]||0:data.total}</button>)}</div>
 <div className="row tools"><input aria-label="Search coupons" placeholder={translate('Search your wallet')} maxLength={100} value={filters.search} onChange={e=>change('search',e.target.value)}/>
 {(['brand','category'] as const).map(k=><select key={k} aria-label={k} value={filters[k]} onChange={e=>change(k,e.target.value)}><option value="">Any {k}</option>{data[k==='brand'?'brands':'categories'].map(v=><option key={v}>{v}</option>)}</select>)}
 <select aria-label="Sort by expiry" value={filters.sort} onChange={e=>change('sort',e.target.value)}><option value="asc">{translate('Earliest expiry')}</option><option value="desc">{translate('Latest expiry')}</option></select>
 <button onClick={()=>setList(!list)}>{list?'Grid':'List'} view</button></div>
 {!data.items.length&&<p>{data.total?'No matching coupons.':'Your wallet is empty. Add your first coupon above.'}</p>}
 <div className={list?'stack':'cards'}>{data.items.map(x=><article key={x.id}>
 <small>{x.brand} · {x.category}</small><h2>{x.type==='fixed'?'₹':''}{x.value}{x.type==='percent'?'%':''} off</h2>
 <strong>{x.title}</strong><p>{translate(x.status)} · {date(x.expiry)}</p>
 <div className="row"><code>{x.code}</code><button onClick={async()=>{try{await navigator.clipboard.writeText(x.code);tell('Code copied.')}catch{tell('Select the code to copy it manually.')}}}>{translate('Copy')}</button></div>
 <details><summary>{translate('Details and actions')}</summary>
 <p>Valid from {date(x.start)} · Minimum ₹{x.minimum}{x.cap?' · Up to ₹'+x.cap:''}</p>
 {x.redeemed&&<p>Redeemed {new Date(x.redeemed).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>}
 <p>{x.terms}</p><p>{x.notes}</p>
 {x.url&&<p><a href={x.url} target="_blank" rel="noopener noreferrer">{translate('Visit merchant ↗')}</a></p>}
 {x.hasImage&&<button onClick={()=>show(photo===x.id?'':x.id)}>{translate('Toggle screenshot')}</button>}
 {photo===x.id&&<img alt="Coupon screenshot" src={root+'/'+x.id+'/image?v='+revision}/>}
 {x.listing?<a href={x.listing.visibility==='exchange'&&x.status!=='Expired'?'/exchange':'/market?view=mine'}>{translate('Manage shared coupon →')}</a>:<div className="row">{!x.received&&['Active','Expiring soon'].includes(x.status)&&<><button disabled={busy} onClick={()=>share(x,'public')}>{translate('Offer free')}</button><button disabled={busy} onClick={()=>share(x,'private')}>{translate('Share by link')}</button><button disabled={busy} onClick={()=>share(x,'exchange')}>{translate('List for exchange')}</button></>}<button onClick={()=>{tell('');edit(x);window.scrollTo(0,0)}}>{translate('Edit')}</button>
 {['Active','Expiring soon'].includes(x.status)&&<button disabled={busy} onClick={()=>confirm('Mark as redeemed?')&&mutate('/'+x.id+'/redeem','POST')}>{translate('Mark redeemed')}</button>}
 <button disabled={busy} onClick={()=>confirm('Delete this coupon permanently?')&&mutate('/'+x.id,'DELETE')}>{translate('Delete')}</button></div>}
 </details></article>)}</div>
 {data.found>12&&<div className="row"><button disabled={page===1} onClick={()=>change('page',String(page-1))}>{translate('Previous')}</button>{page}<button disabled={page*12>=data.found} onClick={()=>change('page',String(page+1))}>{translate('Next')}</button></div>}</>:!note&&<p>Opening wallet…</p>}
 </main>
}
