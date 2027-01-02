import {pushRoutes} from './push.js'
import {platform} from './platform.js'
import {disputes} from './disputes.js'
import { community } from './community.js'
import { checkout } from './checkout.js'
import { reminderRoutes,indexes } from './reminders.js'
import { wallet } from './wallet.js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { randomBytes, createHash } from 'node:crypto'
import { hash, verify } from 'argon2'
import { SignJWT, jwtVerify } from 'jose'
import mongoose from 'mongoose'
import { z } from 'zod'
import type { providers } from './providers.js'

const token = () => randomBytes(32).toString('hex')
const digest = (value:string) => createHash('sha256').update(value).digest('hex')
const password = z.string().min(12).max(128)
const email = z.string().trim().email().max(254).toLowerCase()
const name = z.string().trim().min(1).max(64)
const phone = z.string().regex(/^\+91[6-9]\d{9}$/)
const code = z.string().regex(/^[a-f0-9]{64}$/)
const prefix = '/api/v1/auth'
const lifetime = 30 * 86400
type User = { restricted?:boolean, _id:string, name:string, email?:string, phone?:string, google?:string, role:string,
  password?:string, verified:boolean, version:number, verify?:string, retryAt?:Date, reset?:string, until?:Date }
type Session = { _id:string, uid:string, version:number, refresh:string, expires:Date, created:Date }
const profile = (u:User) => ({id:u._id,name:u.name,email:u.email,phone:u.phone,role:u.role})

export async function installAuth(app:FastifyInstance, p:ReturnType<typeof providers>) {
  if (p.secret.length < 32 || new URL(p.origin).origin !== p.origin ||
    (!p.origin.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(p.origin))) throw Error('Invalid auth configuration')
  const key = new TextEncoder().encode(p.secret)
  const db = mongoose.connection.db!
  const users = db.collection<User>('users')
  const sessions = db.collection<Session>('sessions')
  for (const field of ['email','phone','google']) await users.createIndex({[field]:1},{unique:true,sparse:true})
  await sessions.createIndex({expires:1},{expireAfterSeconds:0})
  await sessions.createIndex({refresh:1},{unique:true})
  await sessions.createIndex({uid:1})
  const options = { httpOnly:true, secure:p.origin.startsWith('https:'), sameSite:'lax' as const, path:'/' }
  const denied = (r:FastifyReply) => r.code(401).send({error:'Sign in again or check your details.'})
  const unavailable = (r:FastifyReply) => r.code(503).send({error:'Sign-in provider unavailable.'})
  const clear = (r:FastifyReply) => r.clearCookie('access',options).clearCookie('refresh',options)
  async function issue(r:FastifyReply,u:User,sid=token(),raw=token(),expires=new Date(Date.now()+lifetime*1000),renew=false) {
    if (!renew) await sessions.insertOne({_id:sid,uid:u._id,version:u.version,refresh:digest(raw),created:new Date(),expires})
    const jwt = await new SignJWT({sid}).setSubject(u._id).setIssuer('shareoff').setAudience('web')
      .setProtectedHeader({alg:'HS256'}).setIssuedAt().setExpirationTime('15m').sign(key)
    r.setCookie('access',jwt,{...options,maxAge:900})
    r.setCookie('refresh',raw,{...options,expires})
    return profile(u)
  }
  async function current(q:{cookies:Record<string,string|undefined>}) {
    const result = await jwtVerify(q.cookies.access || '',key,{algorithms:['HS256'],issuer:'shareoff',audience:'web'}).catch(()=>null)
    const sid = result?.payload.sid
    if (typeof sid !== 'string' || !result?.payload.sub) return
    const s = await sessions.findOne({_id:sid,uid:result.payload.sub,expires:{$gt:new Date()}})
    if (!s) return
    const u = await users.findOne({_id:s.uid,version:s.version,verified:true})
    if (u) return {u,sid}
  }
  await app.register(async api => {
    await api.register(cookie)
    await api.register(rateLimit,{max:40,timeWindow:'1 minute'})
    api.addHook('onRequest',async(q,r)=>{
      r.header('Cache-Control','no-store')
      if (q.method!=='GET' && q.headers.origin!==p.origin) return r.code(403).send({error:'Invalid origin'})
    })
    api.setErrorHandler((err:Error & {statusCode?:number},_q,r)=>{
      const status = err instanceof z.ZodError ? 400 : err.statusCode || 500
      r.code(status).send({error:status===429?'Please wait before retrying.':status===400?'Check your details.':'Request failed.'})
    })
    await pushRoutes(api,current)
    await platform(api,async q=>(await current(q))?.u)
    await disputes(api,async q=>(await current(q))?.u)
    await community(api,p.origin,async q=>(await current(q))?.u._id)
    await checkout(api,async q=>{
      const u=(await current(q))?.u
      if(u?.restricted && q.method==='POST' && !q.url.endsWith('/check') && !q.url.endsWith('/refund'))return undefined
      return u?._id
    })
    await indexes()
    reminderRoutes(api,async q=>(await current(q))?.u._id)
    api.get('/providers',async()=>({email:!!p.mail,google:p.googleId,sms:!!p.sms}))
    const limit = {config:{rateLimit:{max:5,timeWindow:'1 minute'}}}
    const accepted = {message:'If eligible, check your email for a link.'}
    api.post('/register',limit,async(q,r)=>{
      const b = z.object({email,password,name}).strict().parse(q.body)
      if (!p.mail) return unavailable(r)
      const raw = token()
      const user:User = {_id:token(),email:b.email,name:b.name,password:await hash(b.password),role:'user',verified:false,version:0,
        verify:digest(raw),retryAt:new Date(Date.now()+60000),until:new Date(Date.now()+1200000)}
      try { await users.insertOne(user) } catch (e:any) {
        if (e.code!==11000) throw e
        const { _id, ...replacement } = user
        const replaced = await users.replaceOne({email:b.email,verified:false,until:{$lt:new Date()}},replacement)
        if (!replaced.modifiedCount) return accepted
      }
      try { await p.mail(b.email,'verify',raw) } catch {
        await users.deleteOne({verify:digest(raw),verified:false})
        return unavailable(r)
      }
      return accepted
    })
    api.post('/resend',limit,async(q,r)=>{
      const b = z.object({email,password}).strict().parse(q.body)
      if (!p.mail) return unavailable(r)
      const now = new Date()
      const pending = await users.findOne({email:b.email,verified:false,until:{$gt:now}})
      if (!pending?.password || !pending.verify || !await verify(pending.password,b.password)) return accepted
      const raw = token()
      const next = digest(raw)
      const result = await users.updateOne({
        _id:pending._id,verified:false,verify:pending.verify,until:{$gt:now},
        $or:[{retryAt:{$exists:false}},{retryAt:{$lte:now}}]
      },{$set:{verify:next,retryAt:new Date(Date.now()+60000),until:new Date(Date.now()+1200000)}})
      if (!result.modifiedCount) return accepted
      try { await p.mail(b.email,'verify',raw) } catch {
        await users.updateOne({_id:pending._id,verified:false,verify:next},
          {$set:{verify:pending.verify,until:pending.until}})
        return unavailable(r)
      }
      return accepted
    })
    api.post('/verify',limit,async(q,r)=>{
      const b = z.object({token:code,password}).parse(q.body)
      const pending = await users.findOne({verify:digest(b.token),verified:false})
      if (!pending?.password || !await verify(pending.password,b.password)) return denied(r)
      const u = await users.findOneAndUpdate({verify:digest(b.token),until:{$gt:new Date()}},
        {$set:{verified:true},$unset:{verify:'',retryAt:'',until:''}},{returnDocument:'after'})
      return u ? issue(r,u) : denied(r)
    })
    api.post('/login',limit,async(q,r)=>{
      const b = z.object({email,password}).parse(q.body)
      const u = await users.findOne({email:b.email,verified:true})
      if (!u?.password || !await verify(u.password,b.password)) return denied(r)
      return issue(r,u)
    })
    api.post('/forgot',limit,async(q,r)=>{
      const b = z.object({email}).parse(q.body)
      if (!p.mail) return unavailable(r)
      const raw = token()
      const u = await users.findOneAndUpdate({email:b.email,verified:true,password:{$exists:true}},
        {$set:{reset:digest(raw),until:new Date(Date.now()+1200000)}})
      if (u) await p.mail(b.email,'reset',raw).catch(()=>undefined)
      return accepted
    })
    api.post('/reset',limit,async(q,r)=>{
      const b = z.object({token:code,password}).parse(q.body)
      const u = await users.findOneAndUpdate({reset:digest(b.token),until:{$gt:new Date()}},
        {$set:{password:await hash(b.password)},$inc:{version:1},$unset:{reset:'',until:''}})
      if (!u) return denied(r)
      await sessions.deleteMany({uid:u._id,version:u.version})
      clear(r)
      return {message:'Password updated. Sign in again.'}
    })
    api.post('/google',limit,async(q,r)=>{
      if (!p.google) return unavailable(r)
      const b = z.object({credential:z.string().max(8192)}).parse(q.body)
      const g = await p.google(b.credential).catch(()=>null)
      if (!g) return denied(r)
      let u = await users.findOne({google:g.sub})
      if (!u) {
        u = {_id:token(),google:g.sub,email:g.email,name:g.name,role:'user',verified:true,version:0}
        try { await users.insertOne(u) } catch { return denied(r) }
      }
      return issue(r,u)
    })
    api.post('/sms',limit,async(q,r)=>{
      const b = z.object({phone}).parse(q.body)
      if (!p.sms || !await p.sms(b.phone)) return unavailable(r)
      return {message:'Enter your SMS code.'}
    })
    api.post('/otp',limit,async(q,r)=>{
      const b = z.object({phone,otp:z.string().regex(/^\d{6}$/)}).parse(q.body)
      if (!p.sms || !await p.sms(b.phone,b.otp)) return denied(r)
      const u = await users.findOneAndUpdate({phone:b.phone},{$setOnInsert:{_id:token(),phone:b.phone,name:'Member',role:'user',verified:true,version:0}},
        {upsert:true,returnDocument:'after'})
      return u ? issue(r,u) : denied(r)
    })
    api.post('/refresh',async(q,r)=>{
      if (!q.cookies.refresh) return denied(r)
      const raw = token()
      const s = await sessions.findOneAndUpdate({refresh:digest(q.cookies.refresh),expires:{$gt:new Date()}},{$set:{refresh:digest(raw)}})
      const u = s && await users.findOne({_id:s.uid,version:s.version,verified:true})
      if (!s || !u) return denied(r)
      return issue(r,u,s._id,raw,s.expires,true)
    })
    api.post('/logout',async(q,r)=>{
      const c = await current(q)
      if (c) await sessions.deleteOne({_id:c.sid})
      if (q.cookies.refresh) await sessions.deleteOne({refresh:digest(q.cookies.refresh)})
      clear(r)
      return {ok:true}
    })
    api.get('/me',async(q,r)=>{
      const c = await current(q)
      return c ? profile(c.u) : denied(r)
    })
    api.post('/profile',async(q,r)=>{
      const c = await current(q)
      if (!c) return denied(r)
      const b = z.object({name}).strict().parse(q.body)
      await users.updateOne({_id:c.u._id},{$set:b})
      return profile({...c.u,...b})
    })
    api.get('/sessions',async(q,r)=>{
      const c = await current(q)
      if (!c) return denied(r)
      const list = await sessions.find({uid:c.u._id,version:c.u.version,expires:{$gt:new Date()}}).toArray()
      return list.map(s=>({id:s._id,created:s.created,current:s._id===c.sid}))
    })
    api.post('/revoke',async(q,r)=>{
      const c = await current(q)
      if (!c) return denied(r)
      const {id} = z.object({id:code}).parse(q.body)
      await sessions.deleteOne({_id:id,uid:c.u._id})
      return {ok:true}
    })
    api.get('/admin',async(q,r)=>{
      const c = await current(q)
      if (!c) return denied(r)
      if (c.u.role!=='admin') return r.code(403).send({error:'Administrator required'})
      return {ok:true}
    })
  },{prefix})
  await wallet(app,p.origin,async q=>(await current(q))?.u._id)
}
