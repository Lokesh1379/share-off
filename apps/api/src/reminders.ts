import {deliver} from './push.js'
import mongoose from 'mongoose'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'

const schema = z.object({
  days:z.array(z.union([z.literal(7),z.literal(3),z.literal(1),z.literal(0)])).max(4),
  time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  inbox:z.boolean(),email:z.boolean()
}).strict()
type Settings = z.infer<typeof schema>
const defaults:Settings = {days:[7,3,1,0],time:'09:00',inbox:true,email:false}
type Notice = {_id:string,owner:string,created:Date,expiry:string,title:string,read:boolean,days:number}
type Delivery = {_id:string,owner:string,created:Date,attempts:number,state:string,next:Date,accepted?:Date}
const db = ()=>mongoose.connection.db!
const prefs = ()=>db().collection<Settings & {_id:string}>('notificationPreferences')
const inbox = ()=>db().collection<Notice>('notifications')
const deliveries = ()=>db().collection<Delivery>('reminderDeliveries')
const accounts = ()=>db().collection<{_id:string,email?:string,verified:boolean}>('users')
const coupons = ()=>db().collection<{_id:string,owner:string,expiry:string,title:string,redeemed?:string}>('coupons')
type Send = (to:string,days:number,expiry:string,key:string)=>Promise<void>
export const sendEmail:Send = async(to,days,expiry,key)=>{
  const {RESEND_API_KEY,EMAIL_FROM,APP_ORIGIN}=process.env
  if (!RESEND_API_KEY || !EMAIL_FROM || !APP_ORIGIN) throw Error('Missing mail configuration')
  const when = days===0?'today':days===1?'tomorrow':'in '+days+' days'
  const response = await fetch('https://api.resend.com/emails',{
    method:'POST',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},
    body:JSON.stringify({from:EMAIL_FROM,to:[to],subject:'A ShareOff coupon expires '+when,
      text:'Your coupon expires on '+expiry+' (India time). Open your private wallet: '+APP_ORIGIN+'/wallet\nManage reminders: '+APP_ORIGIN+'/notifications'})
  })
  if(!response.ok)throw Error('Email rejected')
}

export async function indexes(){
  await coupons().createIndex({expiry:1})
  await inbox().createIndex({owner:1,created:-1})
  await deliveries().createIndex({created:1},{expireAfterSeconds:90*86400})
}

export async function scan(now=new Date(),send:Send=sendEmail){
  const local = new Date(now.getTime()+19800000)
  const time = local.toISOString().slice(11,16)
  const offsets = new Map(([7,3,1,0] as const).map(n=>[new Date(local.getTime()+n*86400000).toISOString().slice(0,10),n] as const))
  const cursor=coupons().find({expiry:{$in:[...offsets.keys()]},redeemed:{$exists:false}},
    {projection:{owner:1,title:1,expiry:1}})
  for await(const coupon of cursor){
    const {owner,expiry,title}=coupon
    const days=offsets.get(expiry)!
    const settings=await prefs().findOne({_id:owner}) ?? defaults
    if(time<settings.time || !settings.days.includes(days) || (!settings.email&&!settings.inbox))continue
    const user=await accounts().findOne({_id:owner,verified:true},{projection:{email:1}})
    if(!user)continue
    const _id=createHash('sha256').update([owner,coupon._id,expiry,days].join(':')).digest('hex')
    const active=()=>coupons().findOne({_id:coupon._id,owner,expiry,redeemed:{$exists:false}},{projection:{_id:1}})
    if(!await active())continue
    if(settings.inbox){
      await inbox().updateOne({_id},{$setOnInsert:{owner,expiry,title,days,created:now,read:false}},{upsert:true})
    }
    if(settings.inbox)await deliver(owner,_id).catch(()=>console.error('Push dispatch failed'))
    if(!settings.email || !user.email)continue
    await deliveries().updateOne({_id},{$setOnInsert:{owner,created:now,state:'queued',attempts:0,next:now}},{upsert:true})
    const claim=await deliveries().findOneAndUpdate({_id,state:{$in:['queued','retry','sending']},next:{$lte:now},attempts:{$lt:5}},
      {$inc:{attempts:1},$set:{state:'sending',next:new Date(now.getTime()+300000)}})
    if(!claim || !await active())continue
    try{
      await send(user.email,days,expiry,_id)
    }catch{
      await deliveries().updateOne({_id,state:'sending'},{$set:{state:claim.attempts===4?'failed':'retry',next:new Date(now.getTime()+300000*2**claim.attempts)}})
      continue
    }
    await deliveries().updateOne({_id},{$set:{state:'accepted',accepted:now}})
  }
}

export function reminderRoutes(api:FastifyInstance,ownerOf:(q:FastifyRequest)=>Promise<string|undefined>){
  api.get('/notifications',async(q,r)=>{
    const owner=await ownerOf(q)
    if(!owner)return r.code(401).send({error:'Sign in required'})
    const doc=await prefs().findOne({_id:owner},{projection:{_id:0}})
    const account=await accounts().findOne({_id:owner},{projection:{email:1}})
    const items=await inbox().find({owner},{projection:{owner:0}}).sort({created:-1}).limit(50).toArray()
    return {items,unread:await inbox().countDocuments({owner,read:false}),preferences:doc??defaults,
      emailAvailable:!!(account?.email && process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.APP_ORIGIN)}
  })
  api.post('/notifications/preferences',async(q,r)=>{
    const owner=await ownerOf(q)
    if(!owner)return r.code(401).send({error:'Sign in required'})
    const settings=schema.parse(q.body)
    if(settings.email && !await accounts().findOne({_id:owner,email:{$exists:true},verified:true}))return r.code(400).send({error:'Verified email required'})
    await prefs().updateOne({_id:owner},{$set:settings},{upsert:true})
    return {ok:true}
  })
  api.post('/notifications/read',async(q,r)=>{
    const owner=await ownerOf(q)
    if(!owner)return r.code(401).send({error:'Sign in required'})
    const {id}=z.object({id:z.union([z.literal('all'),z.string().regex(/^[a-f0-9]{64}$/)])}).strict().parse(q.body)
    await inbox().updateMany({owner,...(id==='all'?{}:{_id:id})},{$set:{read:true}})
    return {ok:true}
  })
}
