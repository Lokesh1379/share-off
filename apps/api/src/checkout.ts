import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto'
import type {FastifyInstance,FastifyRequest} from 'fastify'
import mongoose from 'mongoose'
import {z} from 'zod'

type Attempt={id:string,buyer:string,until:Date,created:Date,provider?:string,payment?:string,
  state:'starting'|'pending'|'failed'|'held'|'review'|'refund_requested'}
type Offer={_id:string,seller:string,amount:number,fee:number,title:string,created:Date,
  attempts:Attempt[],lock?:string,until?:Date,sold?:string,code:string}

export async function checkout(api:FastifyInstance,ownerOf:(q:FastifyRequest)=>Promise<string|undefined>){
 const offers=mongoose.connection.db!.collection<Offer>('sandboxOffers')
 await offers.createIndex({'attempts.id':1})
 await offers.createIndex({seller:1,created:-1})
 await offers.createIndex({'attempts.buyer':1,created:-1})
 const key=process.env.RAZORPAY_TEST_KEY_ID||''
 const secret=process.env.RAZORPAY_TEST_KEY_SECRET||''
 const bps=Number(process.env.COMMISSION_BPS||1000)
 const enabled=/^rzp_test_[a-zA-Z0-9]+$/.test(key)&&!!secret&&Number.isInteger(bps)&&bps>=0&&bps<=10000
 async function gateway(path:string,body?:object){
   if(!enabled)throw Error()
   const res=await fetch('https://api.razorpay.com/v1/'+path,{
     method:body?'POST':'GET',headers:{'Content-Type':'application/json',
     Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64')},
     body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)})
   if(!res.ok)throw Error()
   return res.json()
 }
 const uuid=(q:FastifyRequest)=>z.uuid().parse((q.params as {id:string}).id)
 const unlocked=()=>({sold:{$exists:false as const},$or:[{until:{$lte:new Date()}},{until:{$exists:false as const}}]})
 api.get('/sandbox',async(q,r)=>{
   const uid=await ownerOf(q)
   if(!uid)return r.code(401).send({error:'Sign in required'})
   if(!enabled)return {enabled:false}
   const rows=await offers.find({$or:[{seller:uid},{'attempts.buyer':uid},{$and:[unlocked()]}]}).sort({created:-1}).limit(100).toArray()
   const items=rows.map(x=>({id:x._id,title:x.title,amount:x.amount,mine:x.seller===uid,
     available:!x.sold&&(!x.until||x.until<=new Date())}))
   const orders=rows.flatMap(x=>x.attempts.filter(a=>a.buyer===uid||x.seller===uid).map(a=>({
     id:a.id,title:x.title,created:a.created,until:a.until,amount:x.amount,fee:x.fee,net:x.amount-x.fee,
     selling:x.seller===uid,state:['starting','pending'].includes(a.state)&&a.until<=new Date()?'expired':a.state,
     provider:a.buyer===uid?a.provider:undefined,code:a.buyer===uid&&a.state==='held'?x.code:undefined
   }))).sort((a,b)=>b.created.getTime()-a.created.getTime())
   return {enabled:true,key,bps,items,orders}
 })
 api.post('/sandbox',async(q,r)=>{
   const seller=await ownerOf(q)
   if(!seller||!enabled)return r.code(403).send({error:'Sandbox unavailable'})
   const {amount,title}=z.object({amount:z.number().int().min(500).max(1000000),
     title:z.enum(['Grocery','Travel','Fashion','Electronics','Food'])}).strict().parse(q.body)
   const _id=randomUUID()
   await offers.insertOne({_id,seller,title,amount,fee:Math.round(amount*bps/10000),attempts:[],created:new Date(),code:'DEMO-'+randomUUID()})
   return {id:_id}
 })
 api.post('/sandbox/:id/reserve',async(q,r)=>{
   const buyer=await ownerOf(q)
   if(!buyer||!enabled)return r.code(403).send({error:'Sandbox unavailable'})
   const _id=uuid(q),id=randomUUID(),until=new Date(Date.now()+600000)
   const seller=(await offers.findOne({_id},{projection:{seller:1}}))?.seller
   if(!seller||await mongoose.connection.db!.collection<{_id:string,restricted:boolean}>('users').findOne({_id:seller,restricted:true}))
     return r.code(409).send({error:'Offer unavailable.'})
   const x=await offers.findOneAndUpdate({_id,seller:{$ne:buyer},...unlocked()},
     {$set:{lock:id,until},$push:{attempts:{id,buyer,until,created:new Date(),state:'starting'}}})
   if(!x)return r.code(409).send({error:'Offer unavailable or already reserved.'})
   const match={_id,lock:id,'attempts.id':id}
   try{
     const result=await gateway('orders',{amount:x.amount,currency:'INR',receipt:id})
     if(!/^order_[a-zA-Z0-9]+$/.test(result.id)||result.amount!==x.amount||result.currency!=='INR')throw Error()
     await offers.updateOne(match,{$set:{'attempts.$.provider':result.id,'attempts.$.state':'pending'}})
     return {id,provider:result.id,amount:x.amount}
   }catch{
     await offers.updateOne(match,{$unset:{lock:'',until:''},$set:{'attempts.$.state':'failed'}})
     return r.code(502).send({error:'Test order creation failed. Try again.'})
   }
 })
 api.post('/sandbox/:id/check',async(q,r)=>{
   const buyer=await ownerOf(q),id=uuid(q)
   if(!buyer||!enabled)return r.code(403).send({error:'Sandbox unavailable'})
   const x=await offers.findOne({'attempts.id':id})
   const a=x?.attempts.find(o=>o.id===id&&o.buyer===buyer)
   if(!x||!a?.provider)return r.code(404).send({error:'Order unavailable'})
   const proof=z.union([z.object({sync:z.literal(true)}).strict(),z.object({
      razorpay_payment_id:z.string().regex(/^pay_[a-zA-Z0-9]+$/),razorpay_order_id:z.string(),
      razorpay_signature:z.string().regex(/^[a-f0-9]{64}$/)}).strict()]).parse(q.body)
   let paymentId:string|undefined
   if(!('sync' in proof)){
     paymentId=proof.razorpay_payment_id
     const expected=createHmac('sha256',secret).update(a.provider+'|'+paymentId).digest()
     if(proof.razorpay_order_id!==a.provider||!timingSafeEqual(expected,Buffer.from(proof.razorpay_signature,'hex')))
       return r.code(400).send({error:'Invalid checkout signature'})
   }
   if(a.state!=='pending')return {state:a.state}
   const result=await gateway('orders/'+a.provider+'/payments').catch(()=>null)
   if(!Array.isArray(result?.items))return r.code(502).send({error:'Check payment status again later.'})
   const payment=result.items.find((p:Record<string,unknown>)=>p.order_id===a.provider&&p.status==='captured'&&
      p.currency==='INR'&&p.amount===x.amount&&p.amount_refunded===0&&typeof p.id==='string'&&(!paymentId||p.id===paymentId))
   if(!payment)return {state:'pending'}
   const match={_id:x._id,attempts:{$elemMatch:{id,buyer,state:'pending' as const}}}
   const done=await offers.updateOne({...match,lock:id,until:{$gt:new Date()},sold:{$exists:false}},
     {$set:{sold:id,'attempts.$.state':'held','attempts.$.payment':payment.id}})
   if(done.modifiedCount)return {state:'held'}
   await offers.updateOne(match,{$set:{'attempts.$.state':'review','attempts.$.payment':payment.id}})
   const latest=await offers.findOne({_id:x._id})
   return {state:latest?.attempts.find(o=>o.id===id)?.state}
 })
 api.post('/sandbox/:id/refund',async(q,r)=>{
   const buyer=await ownerOf(q),id=uuid(q)
   if(!buyer||!enabled)return r.code(403).send({error:'Sandbox unavailable'})
   const res=await offers.updateOne({attempts:{$elemMatch:{id,buyer,state:{$in:['held','review']}}}},
     {$set:{'attempts.$.state':'refund_requested'}})
   if(!res.modifiedCount)return r.code(409).send({error:'Refund request unavailable.'})
   return {state:'refund_requested'}
 })
}
