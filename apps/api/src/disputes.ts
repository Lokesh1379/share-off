import type {FastifyInstance,FastifyRequest} from 'fastify'
import mongoose from 'mongoose'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {z} from 'zod'

type Actor={_id:string,role:string}
type Case={_id:string,thread:string,author:string,subject:string,kind:string,reason:string,
 created:Date,image?:string,state:string,decision?:string,hasImage:boolean}
type Event={actor:string,subject:string,action:string,reason:string,created:Date,caseId:string}
export async function disputes(api:FastifyInstance,actor:(q:FastifyRequest)=>Promise<Actor|undefined>){
 const db=mongoose.connection.db!
 const cases=db.collection<Case>('disputes')
 const users=db.collection<Actor & {restricted?:boolean}>('users')
 const logs=db.collection<Event>('moderationAudit')
 const orders=db.collection<{seller:string,attempts:{id:string,state:string,buyer:string}[]}>('sandboxOffers')
 const exchanges=db.collection<{_id:string,from:string,to:string,state:string}>('exchanges')
 await cases.createIndex({author:1,thread:1},{unique:true})
 await cases.createIndex({subject:1,state:1})
 const admin=(u:Actor,x:Case)=>u.role==='admin'&&u._id!==x.subject&&u._id!==x.author
 const reason=z.string().trim().min(5).max(1000)
 const limit={config:{rateLimit:{max:30,timeWindow:60000}}}
 api.post('/cases',{...limit,bodyLimit:2900000},async(q,r)=>{
   const u=await actor(q)
   if(!u)return r.code(401).send({error:'Sign in required'})
   const author=u._id
   const b=z.object({thread:z.uuid(),reason,image:z.string().max(2800000).optional()}).strict().parse(q.body)
   const thread=b.thread
   const trade=await exchanges.findOne({_id:thread,state:'accepted',$or:[{from:author},{to:author}]})
   const order=trade?null:await orders.findOne({attempts:{$elemMatch:{buyer:author,id:thread,state:{$in:['held','review','refund_requested']}}}})
   const subject=trade?(trade.from===author?trade.to:trade.from):order?.seller
   if(!subject||subject===author)return r.code(404).send({error:'Choose a completed exchange or eligible sandbox purchase.'})
   let image:string|undefined
   if(b.image){
     try{
       const match=/^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(b.image)
       if(!match)throw Error()
       const input=sharp(Buffer.from(match[2],'base64'),{limitInputPixels:16000000})
       if((await input.metadata()).format!==match[1])throw Error()
       image=(await input.rotate().resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).webp().toBuffer()).toString('base64')
     }catch{return r.code(400).send({error:'Use a valid PNG, JPEG or WebP image.'})}
   }
   const _id=randomUUID()
   const result=await cases.updateOne({thread,author},{$setOnInsert:{_id,subject,kind:trade?'exchange':'sandbox',
     reason:b.reason,image,hasImage:!!image,state:'open',created:new Date()}},{upsert:true})
   if(!result.upsertedCount)return r.code(409).send({error:'Case already opened.'})
   return {id:_id}
 })
 api.get('/cases',limit,async(q,r)=>{
   const u=await actor(q)
   if(!u)return r.code(401).send({error:'Sign in required'})
   const moderator=u.role==='admin'
   const list=await cases.find(moderator?{subject:{$ne:u._id}}:{author:u._id},{projection:{image:0}}).sort({created:-1}).limit(100).toArray()
   const items=await Promise.all(list.map(async x=>{
     const {_id,author,subject,...detail}=x
     if(!admin(u,x))return {id:_id,...detail}
     const since=new Date(Date.now()-30*86400000)
     const reporters=await db.collection('userReports').distinct('author',{subject,created:{$gte:since}})
     const upheld=await cases.countDocuments({subject,state:'upheld'})
     const account=await users.findOne({_id:subject},{projection:{restricted:1,role:1}})
     return {id:_id,...detail,review:true,subject,restricted:!!account?.restricted,
       score:Math.min(100,reporters.length*10+upheld*25),reporters:reporters.length,upheld}
   }))
   const audit=moderator?await logs.find({subject:{$ne:u._id}}).sort({created:-1}).limit(50).toArray():[]
   return {items,audit}
 })
 api.get('/cases/:id/image',limit,async(q,r)=>{
   const u=await actor(q)
   const _id=z.uuid().parse((q.params as {id:string}).id)
   const x=u&&await cases.findOne({_id})
   if(!u||!x?.image||(x.author!==u._id&&!admin(u,x)))return r.code(404).send({error:'Unavailable'})
   return r.type('image/webp').send(Buffer.from(x.image,'base64'))
 })
 api.post('/cases/:id',limit,async(q,r)=>{
   const u=await actor(q)
   if(u?.role!=='admin')return r.code(403).send({error:'Admin required'})
   const _id=z.uuid().parse((q.params as {id:string}).id)
   const {action,reason:note}=z.object({action:z.enum(['upheld','dismissed','restrict','restore']),reason}).strict().parse(q.body)
   const session=await mongoose.startSession()
   try{
     const ok=await session.withTransaction(async()=>{
       const x=await cases.findOne({_id},{session})
       if(!x||!admin(u,x))return false
       const subject=x.subject
       if(action==='restrict'||action==='restore'){
         if(x.state!=='upheld')return false
         const restricted=action==='restrict'
         const changed=await users.updateOne({_id:subject,role:'user',restricted:{$ne:restricted}},{$set:{restricted}},{session})
         if(!changed.modifiedCount)return false
       }else{
         if(x.state!=='open')return false
         if(x.kind==='sandbox'){
           const result=await orders.updateOne({seller:subject,attempts:{$elemMatch:{id:x.thread,buyer:x.author,state:{$in:['held','review','refund_requested']}}}},
             {$set:{'attempts.$.state':action==='upheld'?'refund_approved':'refund_declined'}},{session})
           if(!result.modifiedCount)return false
         }
         await cases.updateOne({_id},{$set:{state:action,decision:note}},{session})
       }
       await logs.insertOne({actor:u._id,subject,caseId:_id,action,reason:note,created:new Date()},{session})
       return true
     })
     if(!ok)return r.code(409).send({error:'Action unavailable. Refresh your case list.'})
     return {ok:true}
   }finally{await session.endSession()}
 })
}
