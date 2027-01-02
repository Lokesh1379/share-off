'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import {useState,useEffect} from 'react'
import {platform} from '../platform'
import '../wallet/wallet.css'
type Deal={_id:string,title:string,terms:string,brand:string,category:string,sponsored:boolean,expiry:string}
export default function Deals(){
 const {t:translate}=useLanguage()
 const [data,set]=useState<{items:Deal[],favorites:string[],until?:string}>({items:[],favorites:[]})
 const [search,query]=useState('')
 const [saved,only]=useState(false)
 const [notice,tell]=useState('')
 async function reload(brand?:string){
  try{
   if(brand)await platform('favorite',{brand,save:!data.favorites.includes(brand)})
   set(await platform('deals'))
   if(location.hash)requestAnimationFrame(()=>document.getElementById(location.hash.slice(1))?.scrollIntoView())
  }catch(e){tell((e as Error).message)}
 }
 useEffect(()=>{void reload()},[])
 const list=data.items.filter(x=>(!saved||data.favorites.includes(x.brand))&&[x.category,x.title,x.brand].join(' ').toLowerCase().includes(search.toLowerCase()))
 return <main className="wallet member"><MemberHeader active="deals"/><a href="/console">{translate('Business console')}</a>
 <h1>{translate('Discover deals')}</h1>
 <p>ShareOff may earn a commission when you shop through these links.</p>
 <div className="row tools"><input placeholder="Search deals, categories or brands" aria-label="Search deals" value={search} onChange={e=>query(e.target.value)}/>
 {data.until&&<button onClick={()=>only(!saved)}>{saved?'All offers':'Favourite brands'}</button>}</div>
 <p role="status">{notice}</p>
 {!list.length&&<p>No matching published deals.</p>}
 <div className="cards">{list.map(x=><article id={x._id} key={x._id}><small>{x.sponsored?'Sponsored · ':''}{x.category} · {x.brand}</small>
 <h3>{x.title}</h3><p>{x.terms}</p><p>Expires {x.expiry} IST</p>
 <div className="row"><button onClick={async()=>{try{const {url}=await platform('visit/'+x._id,{});location.assign(url)}catch(e){tell((e as Error).message)}}}>{translate('Visit merchant ↗')}</button>
 {data.until&&<button onClick={()=>reload(x.brand)}>{data.favorites.includes(x.brand)?'Unfollow':'Follow brand'}</button>}</div></article>)}</div></main>
}
