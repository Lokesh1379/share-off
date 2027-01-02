'use client'
import {useLanguage} from './language'
import {useEffect,useState} from 'react'
import './member.css'

const links=[['wallet','Wallet'],['market','Marketplace'],['exchange','Exchange'],['deals','Deals'],['messages','Messages']]
export function MemberHeader({active}:{active:string}){
 const {locale,change,t}=useLanguage()
 const [dark,set]=useState(false)
 useEffect(()=>set(document.documentElement.dataset.theme==='dark'),[])
 return <header className="memberHeader">
 <a className="wordmark" href="/"><svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#16483b"/><path d="M7 11h22v5a2 2 0 0 0 0 4v5H7v-5a2 2 0 0 0 0-4zM21 12v3m0 2v2m0 2v3" stroke="#c3fb7a" strokeWidth="2" fill="none"/></svg>ShareOff</a>
 <nav aria-label="Main">{links.map(([href,label])=><a key={href} aria-current={active===href?'page':undefined} href={'/'+href}>{t(label)}</a>)}</nav>
 <div><select aria-label={t('Language')} value={locale} onChange={e=>change(e.target.value as typeof locale)}><option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option></select><a aria-label={t('Reminders')} href="/notifications"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 17h14l-2-4V9a5 5 0 0 0-10 0v4z M10 20q2 2 4 0"/></svg></a>
 <button aria-label={t('Dark theme')} aria-pressed={dark} onClick={()=>{
 const value=dark?'light':'dark';document.documentElement.dataset.theme=value;set(!dark);localStorage.setItem('theme',value)
 }}>{dark?'☀':'☾'}</button>
 <a href="/account" aria-current={active==='account'?'page':undefined}>{t('Account')}</a></div></header>
}
