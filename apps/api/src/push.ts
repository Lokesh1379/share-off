import webpush from 'web-push'
import mongoose from 'mongoose'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import type {FastifyInstance,FastifyRequest} from 'fastify'

const config=()=>{
 const {VAPID_PUBLIC_KEY:publicKey,VAPID_PRIVATE_KEY:privateKey,VAPID_SUBJECT:subject}=process.env
 if(publicKey&&privateKey&&subject)return {publicKey,privateKey,subject}
}
const schema=z.object({
 endpoint:z.string().max(2048).url().refine(value=>{
  const u=new URL(value)
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
    ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname)
 }),
 keys:z.object({p256dh:z.string().regex(/^[\w-]{87}$/),auth:z.string().regex(/^[\w-]{22}$/)})
})
type Sub=z.infer<typeof schema>&{_id:string,owner:string,sid:string,expires:Date}
const subs=()=>mongoose.connection.db!.collection<Sub>('pushSubscriptions')
const sessions=()=>mongoose.connection.db!.collection<{_id:string,uid:string,expires:Date}>('sessions')
const logs=()=>mongoose.connection.db!.collection<{_id:string,state:string,at:Date}>('pushLog')
const digest=(s:string)=>createHash('sha256').update(s).digest('hex')

export async function pushRoutes(api:FastifyInstance,current:(q:FastifyRequest)=>Promise<{sid:string,u:{_id:string}}|undefined>){
 await subs().createIndex({expires:1},{expireAfterSeconds:0})
 await subs().createIndex({owner:1,sid:1})
 await logs().createIndex({at:1},{expireAfterSeconds:2592000})
 const opts={config:{rateLimit:{max:20,timeWindow:60000}}}
 api.get('/push',opts,async(q,r)=>{
   const c=await current(q)
   if(!c)return r.code(401).send({error:'Sign in required'})
   return {key:config()?.publicKey,enabled:!!await subs().findOne({owner:c.u._id,sid:c.sid})}
 })
 api.post('/push',opts,async(q,r)=>{
   const c=await current(q)
   if(!c)return r.code(401).send({error:'Sign in required'})
   const owner=c.u._id,sid=c.sid
   if(z.object({disable:z.literal(true)}).strict().safeParse(q.body).success){
     await subs().deleteMany({owner,sid})
     return {enabled:false}
   }
   const sub=schema.parse(q.body)
   const session=await sessions().findOne({_id:sid,uid:owner})
   if(!session||!config())return r.code(503).send({error:'Push unavailable'})
   const _id=digest(sub.endpoint)
   await subs().updateOne({_id},{$set:{...sub,owner,sid,expires:session.expires}},{upsert:true})
   await subs().deleteMany({owner,sid,_id:{$ne:_id}})
   return {enabled:true}
 })
}

export async function deliver(owner:string,notice:string,send=webpush.sendNotification){
 const vapidDetails=config()
 if(!vapidDetails)return
 for await(const s of subs().find({owner,expires:{$gt:new Date()}})){
   if(!await sessions().findOne({_id:s.sid,uid:owner,expires:{$gt:new Date()}})){
     await subs().deleteOne({_id:s._id,sid:s.sid})
     continue
   }
   const _id=digest(notice+s._id)
   const claim=await logs().updateOne({_id},{$setOnInsert:{state:'sending',at:new Date()}},{upsert:true})
   if(!claim.upsertedCount)continue
   try{
     await send({endpoint:s.endpoint,keys:s.keys},JSON.stringify({tag:_id}),{vapidDetails,TTL:3600,timeout:8000})
     await logs().updateOne({_id},{$set:{state:'accepted'}})
   }catch(error){
     if([404,410].includes((error as {statusCode:number}).statusCode))await subs().deleteOne({_id:s._id,sid:s.sid})
     await logs().updateOne({_id},{$set:{state:'failed'}})
   }
 }
}
