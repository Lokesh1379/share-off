import type {FastifyInstance,FastifyRequest} from 'fastify'
import mongoose from 'mongoose'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'

const name=z.string().trim().min(2).max(100)
const deal=z.object({
 title:name,brand:name,category:name,terms:z.string().trim().min(3).max(1000),
 url:z.url({protocol:/^https$/}).max(2048).refine(v=>{const u=new URL(v);return !u.username&&!u.password&&u.hostname.includes('.')}),
 expiry:z.iso.date(),sponsored:z.boolean()
}).strict()
type Deal=z.infer<typeof deal>&{_id:string,owner:string,status:string,created:Date,clicks:number}
type Merchant={_id:string,name:string,status:string}
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10)
export async function platform(api:FastifyInstance,actor:(q:FastifyRequest)=>Promise<{_id:string,role:string,restricted?:boolean}|undefined>){
 const db=mongoose.connection.db!
 const deals=db.collection<Deal>('deals')
 const merchants=db.collection<Merchant>('merchants')
 const premium=db.collection<{_id:string,until:Date}>('subscriptions')
 const conversions=db.collection<{_id:string,deal:string,paise:number,at:Date}>('affiliateConversions')
 const audit=db.collection('platformAudit')
 await deals.createIndex({status:1,expiry:1})
 await conversions.createIndex({deal:1})
 const limit={config:{rateLimit:{max:60,timeWindow:60000}}}
 api.get('/deals',limit,async q=>{
   const uid=(await actor(q))?._id
   const items=await deals.find({status:'published',expiry:{$gte:today()}},{projection:{owner:0,url:0,clicks:0}})
     .sort({sponsored:-1,created:-1}).limit(200).toArray()
   const subscription=uid?await premium.findOne({_id:uid,until:{$gt:new Date()}}):null
   const favorites=uid?await db.collection('favoriteBrands').distinct('brand',{uid}):[]
   return {items,until:subscription?.until,favorites}
 })
 api.post('/favorite',limit,async(q,r)=>{
   const uid=(await actor(q))?._id
   if(!uid||!await premium.findOne({_id:uid,until:{$gt:new Date()}}))return r.code(403).send({error:'Premium membership required'})
   const {brand,save}=z.object({brand:name,save:z.boolean()}).parse(q.body)
   const favorites=db.collection('favoriteBrands')
   if(save)await favorites.updateOne({uid,brand},{$setOnInsert:{uid,brand}},{upsert:true})
   else await favorites.deleteMany({uid,brand})
   return {ok:true}
 })
 api.post('/visit/:id',limit,async(q,r)=>{
   const _id=z.uuid().parse((q.params as {id:string}).id)
   const item=await deals.findOneAndUpdate({_id,status:'published',expiry:{$gte:today()}},{$inc:{clicks:1}})
   if(!item)return r.code(404).send({error:'Deal unavailable'})
   return {url:item.url}
 })
 api.get('/console',limit,async(q,r)=>{
   const u=await actor(q)
   if(!u)return r.code(401).send({error:'Sign in required'})
   const admin=u.role==='admin'
   const account=await merchants.findOne({_id:u._id})
   const offers=await deals.find(admin?{}:{owner:u._id}).sort({created:-1}).limit(100).toArray()
   const totals=await conversions.aggregate<{_id:string,total:number,count:number}>([
     {$match:{deal:{$in:offers.map(o=>o._id)}}},{$group:{_id:'$deal',total:{$sum:'$paise'},count:{$sum:1}}}
   ]).toArray()
   const base={admin,account,offers:offers.map(x=>({...x,report:totals.find(t=>t._id===x._id)}))}
   if(!admin)return base
   const metrics:Record<string,number>={}
   for(const k of ['users','coupons','deals','exchanges','disputes','userReports','listingReports','affiliateConversions'])
     metrics[k]=await db.collection(k).countDocuments()
   const users=await db.collection('users').find({},{projection:{name:1,role:1,restricted:1}}).sort({_id:1}).limit(100).toArray()
   const listings=await db.collection('coupons').find({'listing.visibility':{$in:['exchange','public']}},
     {projection:{_id:0,title:1,brand:1,listing:1}}).limit(100).toArray()
   return {...base,metrics,users,listings,merchants:await merchants.find().limit(100).toArray(),
     reports:await db.collection('listingReports').find().sort({created:-1}).limit(100).toArray(),
     flags:await db.collection('userReports').find().sort({created:-1}).limit(100).toArray(),
     audit:await audit.find().sort({created:-1}).limit(50).toArray()}
 })
 api.post('/console',limit,async(q,r)=>{
   const u=await actor(q)
   if(!u||u.restricted)return r.code(403).send({error:'Access denied'})
   const b=z.object({action:z.string()}).parse(q.body)
   if(b.action==='apply'){
     const company=z.object({name}).parse(q.body)
     await merchants.updateOne({_id:u._id},{$setOnInsert:{name:company.name,status:'pending'}},{upsert:true})
     return {ok:true}
   }
   if(b.action==='submit'){
     if(u.role!=='admin'&&!await merchants.findOne({_id:u._id,status:'approved'}))return r.code(403).send({error:'Merchant approval required'})
     const item=z.object({item:deal}).parse(q.body).item
     if(item.expiry<today())return r.code(400).send({error:'Choose a current or future expiry.'})
     const _id=randomUUID()
     await deals.insertOne({...item,_id,owner:u._id,status:'pending',created:new Date(),clicks:0})
     return {id:_id}
   }
   if(u.role!=='admin')return r.code(403).send({error:'Administrator required'})
   const {action,id}=z.object({action:z.enum(['approve','reject','publish','archive','hide','restore','grant','revoke','conversion']),id:z.string().min(1).max(100)}).parse(q.body)
   const session=await mongoose.startSession()
   try{
     const success=await session.withTransaction(async()=>{
       let ok=false
       if(action==='approve'||action==='reject'){
         ok=!!(await merchants.updateOne({_id:id},{$set:{status:action==='approve'?'approved':'rejected'}},{session})).modifiedCount
         if(action==='reject')await deals.updateMany({owner:id},{$set:{status:'archived'}},{session})
       }else if(action==='publish'||action==='archive'){
         const x=await deals.findOne({_id:id},{session})
         if(!x)return false
         if(action==='publish'&&(x.expiry<today()||!(await merchants.findOne({_id:x.owner,status:'approved'},{session})||
           await db.collection<{_id:string,role:string}>('users').findOne({_id:x.owner,role:'admin'},{session}))))return false
         ok=!!(await deals.updateOne({_id:id},{$set:{status:action==='publish'?'published':'archived'}},{session})).modifiedCount
       }else if(action==='hide'||action==='restore'){
         ok=!!(await db.collection('coupons').updateOne({'listing.id':id,'listing.visibility':{$in:['exchange','public']}},{$set:{'listing.hidden':action==='hide'}},{session})).modifiedCount
       }else if(action==='conversion'){
         const {reference,paise}=z.object({reference:name,paise:z.number().int().min(0).max(1e9)}).parse(q.body)
         if(!await deals.findOne({_id:id},{session}))return false
         ok=!!(await conversions.updateOne({_id:reference},{$setOnInsert:{deal:id,paise,at:new Date()}},{upsert:true,session})).upsertedCount
       }else{
         if(!await db.collection<{_id:string}>('users').findOne({_id:id},{session}))return false
         await premium.updateOne({_id:id},{$set:{until:new Date(Date.now()+(action==='grant'?30:0)*86400000)}},{upsert:true,session})
         ok=true
       }
       if(ok)await audit.insertOne({actor:u._id,action,id,created:new Date()},{session})
       return ok
     })
     return success?{ok:true}:r.code(409).send({error:'Unavailable or already processed.'})
   }finally{await session.endSession()}
 })
}
