'use client'
import {useLanguage} from '../language'
import {MemberHeader} from '../MemberHeader'
import { useState, useEffect, useRef } from 'react'
import Script from 'next/script'

type User = {name:string,email?:string,phone?:string}
type Session = {id:string,current:boolean,created:string}
type Google = {accounts:{id:{initialize:(config:{client_id:string,callback:(data:{credential:string})=>void})=>void,
  renderButton:(el:HTMLElement,config:{theme:string})=>void}}}
const labels = {login:'Sign in',register:'Create account',resend:'Resend verification email',forgot:'Send reset link',reset:'Reset password',
  verify:'Verify email',sms:'Send SMS code',otp:'Verify code'}
type Mode = keyof typeof labels
async function request(path:string,data?:Record<string,string>) {
  const response = await fetch('/api/v1/auth/'+path,data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {cache:'no-store'})
  const result = await response.json().catch(()=>({}))
  if (response.status===401 && path==='reset') throw new Error('This link is invalid or expired. Request another password reset.')
  if (response.status===401 && path==='verify') throw new Error('Check your registration password and use the latest verification link.')
  if (!response.ok) throw new Error(result.error || 'Account service unavailable.')
  return result
}
export default function Account() {
 const {t:translate}=useLanguage()
  const [mode,setMode] = useState<Mode>('login')
  const [user,setUser] = useState<User|null>(null)
  const [sessions,setSessions] = useState<Session[]>([])
  const [providers,setProviders] = useState<{google?:string,sms?:boolean,email?:boolean}>({})
  const [note,setNote] = useState('')
  const [busy,setBusy] = useState(false)
  const [loaded,setLoaded] = useState(false)
  const googleButton = useRef<HTMLDivElement>(null)
  const token = useRef('')
  const started = useRef(false)
  const [phone,setPhone] = useState('+91')
  function change(next:Mode) {setNote('');setMode(next)}
  async function signedIn(u:User) {
    setUser(u)
    setSessions(await request('sessions'))
  }
  useEffect(()=>{
    if (started.current) return
    started.current = true
    const params = new URLSearchParams(location.hash.slice(1))
    const action = params.has('verify')?'verify':params.has('reset')?'reset':null
    if (action) {
      token.current=params.get(action) || ''
      history.replaceState(null,'',location.pathname)
      setMode(action)
    }
    request('providers').then(setProviders).catch(()=>setNote('Cannot connect to ShareOff.'))
    if (!action) request('me').catch(()=>request('refresh',{})).then(signedIn).catch(()=>{})
  },[])
  async function submit(path:string,data:Record<string,string>) {
    setBusy(true);setNote('')
    try {
      const result = await request(path,data)
      if (path==='logout') {setUser(null);setSessions([]);change('login')}
      else if (path==='revoke') setSessions(await request('sessions'))
      else if (result.message) {setMode(path==='sms'?'otp':'login');setNote(['register','resend','forgot'].includes(path)
        ? 'If eligible, check your inbox and spam folder. Use the newest link within 20 minutes.'
        : result.message)}
      else await signedIn(result)
    } catch (e) {setNote(e instanceof Error?e.message:'Please retry.')}
    finally {setBusy(false)}
  }
  useEffect(()=>{
    if (!loaded || !providers.google || !googleButton.current || user || mode!=='login') return
    const id = (window as Window & {google?:Google}).google?.accounts.id
    id?.initialize({client_id:providers.google,callback:({credential})=>void submit('google',{credential})})
    id?.renderButton(googleButton.current,{theme:'outline'})
  },[loaded,providers.google,user,mode])
  return <main className="member account"><MemberHeader active="account"/><div className="accountGrid"><aside className="banner"><small>SHAREOFF</small><h2>{translate(user?'Your shortcuts':'One wallet for all your offers.')}</h2><p>{user?'Jump back into your wallet or check your latest requests.':'Save codes, set expiry reminders and trade eligible coupons with other members.'}</p><a href="/deals">{translate('Discover deals ↗')}</a><a href="/market">{translate('Browse free coupons ↗')}</a>{user&&<a href="/exchange">{translate('Check exchanges ↗')}</a>}</aside><div className="panel">
    <small>{translate('MY ACCOUNT')}</small>
    <h1>{translate(user?'Your profile':labels[mode])}</h1>
    {user ? <>
      <p><a href="/console">{translate('Merchant and admin console')}</a> · <a href="/cases">{translate('Disputes')}</a></p><a href="/wallet">{translate('Open my wallet →')}</a><p>{user.email || user.phone}</p>
      <form onSubmit={e=>{e.preventDefault();void submit('profile',{name:String(new FormData(e.currentTarget).get('name'))})}}>
        <label>{translate('Display name')}<input required maxLength={64} name="name" defaultValue={user.name}/></label>
        <button disabled={busy}>{translate('Save name')}</button>
      </form>
      <h3>{translate('Active sessions')}</h3>
      {sessions.map(s=><p key={s.id}>{new Date(s.created).toLocaleString()} {s.current?' · This device':
        <button disabled={busy} onClick={()=>submit('revoke',{id:s.id})}>{translate('Revoke')}</button>}</p>)}
      <button disabled={busy} onClick={()=>submit('logout',{})}>{translate('Sign out')}</button>
    </> : <>
      <form key={mode} onSubmit={e=>{
        e.preventDefault()
        const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>
        if (mode==='verify'||mode==='reset') data.token=token.current
        void submit(mode,data)
      }}>
        {mode==='resend' && <p>Wait one minute after requesting a link, then enter your registration email and password. If the link expired after 20 minutes, create the account again.</p>}
        {mode==='register' && <label>{translate('Display name')}<input name="name" autoComplete="name" required maxLength={64}/></label>}
        {['register','resend','login','forgot'].includes(mode) && <label>{translate('Email')}<input type="email" name="email" autoComplete="email" required/></label>}
        {['login','register','resend','verify','reset'].includes(mode) && <label>{translate(mode==='verify'?'Confirm the password you registered with':mode==='reset'?'New password':'Password')}<input type="password" name="password" required minLength={12} maxLength={128} placeholder="At least 12 characters" autoComplete={mode==='login'||mode==='resend'||mode==='verify'?'current-password':'new-password'}/></label>}
        {(mode==='sms'||mode==='otp') && <label>{translate('Indian mobile number')}<input type="tel" name="phone" required value={phone} onChange={e=>setPhone(e.target.value)} readOnly={mode==='otp'}/></label>}
        {mode==='otp' && <label>{translate('SMS code')}<input name="otp" inputMode="numeric" autoComplete="one-time-code" required maxLength={6}/></label>}
        <button disabled={busy}>{translate(busy?'Please wait…':labels[mode])}</button>
      </form>
      {mode==='login'?<div className="links">
        {providers.email && <><button onClick={()=>change('register')}>{translate('Create account')}</button><button onClick={()=>change('resend')}>{translate(labels.resend)}</button><button onClick={()=>change('forgot')}>{translate('Forgot password?')}</button></>}
        {providers.sms && <button onClick={()=>change('sms')}>{translate('Use mobile number')}</button>}
        {providers.google && <><Script src="https://accounts.google.com/gsi/client" onReady={()=>setLoaded(true)}/><div ref={googleButton}/></>}
        {providers.email===false && <p>Email registration and recovery are currently unavailable.</p>}
      </div>:<button className="back" onClick={()=>change('login')}>{translate('Back to sign in')}</button>}
    </>}
    <p role="status">{note}</p>
  </div></div></main>
}
