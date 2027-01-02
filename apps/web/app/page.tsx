'use client'
import {useEffect,useState} from 'react'
import {platform} from './platform'
import './home.css'

const copy={
 en:['Deals','Marketplace','Exchange','Messages','Account','Your coupons,','in one place.','Save your codes, get reminders before they expire, and swap offers you won’t use.','Open my wallet','Explore deals','Quick access','Free coupons','Swap coupons','Reminders','Latest deals','View all','No active deals yet. Explore free coupons from members.','Sponsored','Expires','Language','Dark theme','Sample','Loading deals…','Deals are unavailable right now.','Try again','ShareOff may earn a commission on purchases.'],
 hi:['ऑफ़र','बाज़ार','अदला-बदली','संदेश','खाता','आपके कूपन,','एक ही जगह।','कोड सहेजें, समय पर रिमाइंडर पाएँ और जिन कूपन की ज़रूरत नहीं है उन्हें बदलें।','वॉलेट खोलें','ऑफ़र देखें','सीधे जाएँ','मुफ़्त कूपन','कूपन बदलें','रिमाइंडर','नए ऑफ़र','सभी देखें','अभी कोई ऑफ़र नहीं है। सदस्यों के मुफ़्त कूपन देखें।','प्रायोजित','अंतिम तारीख','भाषा','डार्क थीम','उदाहरण','ऑफ़र लोड हो रहे हैं…','अभी ऑफ़र उपलब्ध नहीं हैं।','फिर कोशिश करें','खरीदारी पर ShareOff को कमीशन मिल सकता है।'],
 te:['ఆఫర్లు','మార్కెట్','మార్పిడి','సందేశాలు','ఖాతా','మీ కూపన్లు,','ఒకే చోట.','కోడ్లను దాచుకోండి, గడువు ముగిసేలోగా రిమైండర్లు పొందండి. వాడని కూపన్లను మార్చుకోండి.','వాలెట్ తెరవండి','ఆఫర్లు చూడండి','త్వరిత లింకులు','ఉచిత కూపన్లు','కూపన్ల మార్పిడి','రిమైండర్లు','కొత్త ఆఫర్లు','అన్నీ చూడండి','ప్రస్తుతం ఆఫర్లు లేవు. సభ్యుల ఉచిత కూపన్లు చూడండి.','ప్రాయోజితం','గడువు','భాష','డార్క్ థీమ్','ఉదాహరణ','ఆఫర్లు లోడ్ అవుతున్నాయి…','ప్రస్తుతం ఆఫర్లు అందుబాటులో లేవు.','మళ్లీ ప్రయత్నించండి','మీ కొనుగోళ్లపై ShareOffకు కమిషన్ రావచ్చు.']
}
type Locale=keyof typeof copy
type Deal={_id:string,brand:string,title:string,expiry:string,sponsored:boolean}
const paths=['/deals','/market','/exchange','/messages']
const icons=['M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z M15 7v2m0 2v2m0 2v2','M3 7h17l-4-4m4 14H3l4 4','M5 17h14l-2-4V9a5 5 0 0 0-10 0v4z M10 20q2 2 4 0','M3 4h18v13H9l-6 4z M8 9h8m-8 4h5']
function Icon({n}:{n:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d={icons[n]}/></svg>}
export default function Home(){
 const [locale,lang]=useState<Locale>('en')
 const [dark,theme]=useState(false)
 const [deals,set]=useState<Deal[]>()
 const [failed,fail]=useState(false)
 const t=copy[locale]
 async function reload(){
   fail(false)
   try{const data=await platform('deals');set(data.items.slice(0,3))}
   catch{fail(true)}
 }
 useEffect(()=>{
   const saved=localStorage.getItem('home-language')
   if(saved==='hi'||saved==='te')lang(saved)
   theme(document.documentElement.dataset.theme==='dark')
   void reload()
 },[])
 return <main className="home" lang={locale}>
 <header><a className="brand" href="/"><i><Icon n={0}/></i>ShareOff</a>
 <nav>{paths.map((p,i)=><a key={p} href={p}>{t[i]}</a>)}</nav>
 <div className="prefs"><select aria-label={t[19]} value={locale} onChange={e=>{lang(e.target.value as Locale);localStorage.setItem('home-language',e.target.value)}}>
 <option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option></select>
 <button aria-label={t[20]} aria-pressed={dark} onClick={()=>{
 const next=dark?'light':'dark';document.documentElement.dataset.theme=next;localStorage.setItem('theme',next);theme(!dark)
 }}>{dark?'☀':'☾'}</button><a href="/account">{t[4]} ↗</a></div></header>
 <section className="hero">
 <div><h1>{t[5]}<br/><em>{t[6]}</em></h1><p>{t[7]}</p>
 <div className="cta"><a href="/wallet">{t[8]} →</a><a href="/deals">{t[9]}</a></div></div>
 <div className="art" aria-hidden="true"><div className="orbit"/><div className="ticket back">₹250</div>
 <div className="ticket front"><span>{t[21]}</span>20%<b/></div>
 <div className="pocket"><Icon n={0}/>ShareOff<i/></div><div className="spark">✦</div></div>
 </section>
 <h2>{t[10]}</h2>
 <div className="shortcuts">{['/market','/exchange','/notifications','/messages'].map((href,i)=><a href={href} key={href}><i><Icon n={i}/></i>{t[[11,12,13,3][i]]}<span>↗</span></a>)}</div>
 <div className="heading"><h2>{t[14]}</h2><a href="/deals">{t[15]} →</a></div>
 {failed?<p>{t[23]} <button onClick={reload}>{t[24]}</button></p>:!deals?<p>{t[22]}</p>:!deals.length?<a href="/market">{t[16]} →</a>:<>
 <div className="offers">{deals.map(x=><a key={x._id} href={'/deals#'+x._id}><small>{x.brand}{x.sponsored?' · '+t[17]:''}</small><h3>{x.title}</h3>{t[18]} · {new Date(x.expiry+'T00:00:00+05:30').toLocaleDateString(locale+'-IN',{timeZone:'Asia/Kolkata'})}</a>)}</div>
 <p>{t[25]}</p></>}
 </main>
}
