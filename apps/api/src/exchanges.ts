import type {FastifyInstance,FastifyRequest} from 'fastify'
import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import {z} from 'zod'
import type {Row} from './wallet.js'

function summary(x:Row){
  const {title,brand,category,expiry,type,value,minimum,cap,terms}=x
  return {id:x.listing!.id,title,brand,category,expiry,type,value,minimum,cap,terms}
}
type Card=ReturnType<typeof summary>
type Trade={_id:string,from:string,to:string,give:Card,want:Card,created:Date,
  pair:string,state:'pending'|'accepted'|'rejected'|'cancelled'|'countered'|'closed',previous?:string}
class Conflict extends Error {}

export async function exchanges(api:FastifyInstance,owners:WeakMap<FastifyRequest,string>,
 day:(now:number)=>string,open:(data:string,aad:string)=>Buffer,seal:(data:Buffer,aad:string)=>string){
 const db=mongoose.connection.db!
 const rows=db.collection<Row>('coupons')
 const trades=db.collection<Trade>('exchanges')
 await trades.createIndex({pair:1},{unique:true,partialFilterExpression:{state:'pending'}})
 await trades.createIndex({from:1,created:-1})
 await trades.createIndex({to:1,created:-1})
 const valid=()=>({'listing.visibility':'exchange' as const,'listing.hidden':{$ne:true},
   start:{$lte:day(Date.now())},expiry:{$gte:day(Date.now())},redeemed:{$exists:false as const},received:{$ne:true}})
 api.get('/exchanges',async q=>{
   const uid=owners.get(q)!
   const offers=await rows.find(valid(),{projection:{photo:0,code:0,notes:0,url:0}}).sort({expiry:1}).toArray()
   const active=new Set(offers.map(x=>x.listing!.id))
   const history=await trades.find({$or:[{from:uid},{to:uid}]}).sort({created:-1}).toArray()
   return {offers:offers.map(x=>({...summary(x),mine:x.owner===uid})),
     history:history.map(x=>({id:x._id,outgoing:x.from===uid,created:x.created,give:x.give,want:x.want,
       state:x.state==='pending'&&(!active.has(x.give.id)||!active.has(x.want.id))?'closed':x.state}))}
 })
 api.post('/exchanges',async(q,r)=>{
   const uid=owners.get(q)!
   const input=z.discriminatedUnion('action',[
     z.object({action:z.literal('offer'),give:z.uuid(),want:z.uuid()}).strict(),
     z.object({action:z.literal('counter'),id:z.uuid(),give:z.uuid()}).strict(),
     z.object({action:z.enum(['accept','reject','cancel']),id:z.uuid()}).strict()
   ]).parse(q.body)
   const topology=await db.command({hello:1})
   if(!topology.setName&&topology.msg!=='isdbgrid')return r.code(503).send({error:'Exchanges need a MongoDB replica set.'})
   const session=await mongoose.startSession()
   try{
     return await session.withTransaction(async()=>{
       const prior=input.action==='offer'?null:await trades.findOne({_id:input.id,state:'pending',
         ...(input.action==='cancel'?{from:uid}:{to:uid})},{session})
       if(input.action!=='offer'&&!prior)throw new Conflict()
       if(input.action==='cancel'||input.action==='reject'){
         await trades.updateOne({_id:prior!._id},{$set:{state:input.action==='cancel'?'cancelled':'rejected'}},{session})
         return {ok:true}
       }
       const get=async(id:string)=>{
         const x=await rows.findOne({...valid(),'listing.id':id},{session})
         if(!x||await db.collection<{_id:string,restricted:boolean}>('users').findOne({_id:x.owner,restricted:true},{session}))throw new Conflict()
         return x
       }
       if(input.action==='accept'){
         const a=await get(prior!.give.id)
         const b=await get(prior!.want.id)
         if(a.owner!==prior!.from||b.owner!==uid||a.owner===b.owner)throw new Conflict()
         for(const [x,owner] of [[a,b.owner],[b,a.owner]] as const){
           const code=seal(open(x.code,x.owner+x._id),owner+x._id)
           const result=await rows.updateOne({...valid(),_id:x._id,owner:x.owner,'listing.id':x.listing!.id},
             {$set:{owner,code,received:true,notes:'',url:'',created:new Date().toISOString()},
              $unset:{listing:'',photo:''}},{session})
           if(result.modifiedCount!==1)throw new Conflict()
         }
         const ids=[prior!.give.id,prior!.want.id]
         await trades.updateOne({_id:prior!._id},{$set:{state:'accepted'}},{session})
         await trades.updateMany({state:'pending',$or:[{'give.id':{$in:ids}},{'want.id':{$in:ids}}]},
           {$set:{state:'closed'}},{session})
         return {ok:true}
       }
       if(input.action!=='offer'&&input.action!=='counter')throw new Conflict()
       const a=await get(input.give)
       const b=await get(input.action==='offer'?input.want:prior!.give.id)
       if(a.owner!==uid||b.owner===uid)throw new Conflict()
       if(prior){
         await get(prior.want.id)
         if(a.listing!.id===prior.want.id||b.owner!==prior.from)throw new Conflict()
         await trades.updateOne({_id:prior._id},{$set:{state:'countered'}},{session})
       }
       const give=summary(a),want=summary(b),_id=randomUUID()
       const pair=[give.id,want.id].sort().join(':')
       await trades.insertOne({_id,from:uid,to:b.owner,give,want,pair,state:'pending',
         created:new Date(),...(prior?{previous:prior._id}:{})},{session})
       return {id:_id}
     })
   }catch(e){
     if(e instanceof Conflict||(e as {code?:number}).code===11000)
       return r.code(409).send({error:'Offer unavailable, duplicated or already resolved. Refresh to see current offers.'})
     throw e
   }finally{await session.endSession()}
 })
}
