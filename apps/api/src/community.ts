import type {FastifyInstance} from 'fastify'
import mongoose from 'mongoose'
import {Server} from 'socket.io'
import {parse} from 'cookie'
import {z} from 'zod'
import {randomUUID} from 'node:crypto'

type Review={thread:string,author:string,subject:string,stars:number,text:string,created:Date}
type Message={_id:string,thread:string,author:string,recipient:string,text:string,created:Date,read:boolean}
type Pair={author:string,subject:string}
type Trade={_id:string,from:string,to:string,state:string,created:Date,give:{title:string},want:{title:string}}
type Demo={seller:string,title:string,attempts:{id:string,buyer:string,created:Date}[]}
const db=()=>mongoose.connection.db!
const reviews=()=>db().collection<Review>('reviews')

export async function ratings(ids:string[]){
 const result=await reviews().aggregate<{_id:string,average:number,count:number}>([
   {$match:{subject:{$in:ids}}},{$group:{_id:'$subject',average:{$avg:'$stars'},count:{$sum:1}}}
 ]).toArray()
 return new Map(result.map(x=>[x._id,{average:Number(x.average.toFixed(1)),count:x.count}]))
}

export async function community(api:FastifyInstance,origin:string,
 user:(q:{cookies:Record<string,string|undefined>})=>Promise<string|undefined>){
 const messages=db().collection<Message>('messages')
 const blocks=db().collection<Pair>('blocks')
 const reports=db().collection<Pair & {thread:string,reason:string,created:Date}>('userReports')
 const trades=db().collection<Trade>('exchanges')
 const demos=db().collection<Demo>('sandboxOffers')
 await messages.createIndex({thread:1,created:-1})
 await messages.createIndex({recipient:1,read:1})
 await reviews().createIndex({thread:1,author:1},{unique:true})
 await reviews().createIndex({subject:1})
 await blocks.createIndex({author:1,subject:1},{unique:true})
 await reports.createIndex({thread:1,author:1},{unique:true})

 const io=new Server(api.server,{path:'/api/v1/events',addTrailingSlash:false,serveClient:false,
   allowRequest:(req,cb)=>cb(null,!req.headers.origin||req.headers.origin===origin)})
 io.use(async(socket,next)=>{
   try{
     const uid=await user({cookies:parse(socket.handshake.headers.cookie||'')})
     if(!uid)return next(new Error('Sign in required'))
     socket.data.uid=uid
     next()
   }catch{next(new Error('Session unavailable'))}
 })
 io.on('connection',socket=>{
   socket.join(socket.data.uid)
   const expiry=setTimeout(()=>socket.disconnect(true),900000)
   socket.once('disconnect',()=>clearTimeout(expiry))
 })
 api.addHook('preClose',async()=>{io.disconnectSockets(true);io.engine.close()})
 const notify=(a:string,b:string)=>io.to(a).to(b).emit('inbox-changed')

 async function contexts(uid:string,id?:string){
   const exchanges=await trades.find({$or:[{from:uid},{to:uid}],...(id?{_id:id}:{})}).toArray()
   const orders=await demos.find({$or:[{seller:uid},{'attempts.buyer':uid}],...(id?{'attempts.id':id}:{})},
     {projection:{title:1,seller:1,'attempts.id':1,'attempts.buyer':1,'attempts.created':1}}).toArray()
   return [
     ...exchanges.map(x=>({id:x._id,subject:x.from===uid?x.to:x.from,title:x.give.title+' ↔ '+x.want.title,
       kind:'Exchange · '+x.state,eligible:x.state==='accepted',created:x.created})),
     ...orders.flatMap(x=>x.attempts.filter(a=>(!id||a.id===id)&&(uid===x.seller||uid===a.buyer)).map(a=>({
       id:a.id,subject:uid===x.seller?a.buyer:x.seller,title:x.title,kind:'Sandbox · '+(uid===x.seller?'Sale':'Purchase'),
       eligible:false,created:a.created})))
   ]
 }
 api.get('/inbox',{config:{rateLimit:{max:180,timeWindow:'1 minute'}}},async(q,r)=>{
   const uid=await user(q)
   if(!uid)return r.code(401).send({error:'Sign in required'})
   const {id}=z.object({id:z.uuid().optional()}).parse(q.query)
   const list=await contexts(uid)
   const selected=list.find(x=>x.id===id)
   if(id&&!selected)return r.code(404).send({error:'Conversation unavailable'})
   const ids=[...new Set(list.map(x=>x.subject))]
   const names=await db().collection<{_id:string,name:string}>('users').find({_id:{$in:ids}},{projection:{name:1}}).toArray()
   const byId=new Map(names.map(x=>[x._id,x.name]))
   const scores=await ratings(ids)
   const unread=await messages.aggregate<{_id:string,count:number}>([
     {$match:{recipient:uid,read:false}},{$group:{_id:'$thread',count:{$sum:1}}}
   ]).toArray()
   const counts=new Map(unread.map(x=>[x._id,x.count]))
   const threads=list.map(({subject,...x})=>({...x,name:byId.get(subject)||'Member',rating:scores.get(subject),
     unread:counts.get(x.id)||0})).sort((a,b)=>b.unread-a.unread||b.created.getTime()-a.created.getTime())
   if(!selected)return {threads}
   const subject=selected.subject
   const mine=!!await blocks.findOne({author:uid,subject})
   const blocked=mine||!!await blocks.findOne({author:subject,subject:uid})
   const rows=await messages.find({thread:id,$or:[{author:uid},{recipient:uid}]}).sort({created:-1,_id:-1}).limit(100).toArray()
   const feedback=await reviews().find({thread:id}).toArray()
   return {threads,blocked,mine,feedback:feedback.map(x=>({mine:x.author===uid,stars:x.stars,text:x.text})),
     messages:rows.reverse().map(x=>({id:x._id,mine:x.author===uid,text:x.text,created:x.created,read:x.read}))}
 })
 api.post('/inbox/:id',{config:{rateLimit:{max:90,timeWindow:'1 minute'}}},async(q,r)=>{
   const author=await user(q)
   if(!author)return r.code(401).send({error:'Sign in required'})
   const thread=z.uuid().parse((q.params as {id:string}).id)
   const [context]=await contexts(author,thread)
   if(!context)return r.code(404).send({error:'Conversation unavailable'})
   const {subject}=context
   const action=z.discriminatedUnion('type',[
     z.object({type:z.literal('send'),text:z.string().trim().min(1).max(1500)}).strict(),
     z.object({type:z.literal('review'),stars:z.number().int().min(1).max(5),text:z.string().trim().max(500)}).strict(),
     z.object({type:z.literal('report'),reason:z.string().trim().min(3).max(500)}).strict(),
     z.object({type:z.literal('read'),ids:z.array(z.uuid()).max(100)}).strict(),
     z.object({type:z.enum(['block','unblock'])}).strict()
   ]).parse(q.body)
   const created=new Date()
   if(action.type==='report'){
     await reports.updateOne({thread,author},{$set:{subject,reason:action.reason,created}},{upsert:true})
     return {ok:true}
   }
   if(action.type==='block')await blocks.updateOne({author,subject},{$setOnInsert:{author,subject}},{upsert:true})
   if(action.type==='unblock')await blocks.deleteOne({author,subject})
   if(action.type==='read'){
     await messages.updateMany({thread,recipient:author,_id:{$in:action.ids}},{$set:{read:true}})
   }
   if(action.type==='send'){
     if(await blocks.findOne({$or:[{author,subject},{author:subject,subject:author}]}))
       return r.code(403).send({error:'Messaging is disabled between these accounts.'})
     await messages.insertOne({_id:randomUUID(),thread,author,recipient:subject,text:action.text,created,read:false})
   }
   if(action.type==='review'){
     if(!context.eligible)return r.code(403).send({error:'Only completed exchanges are eligible.'})
     const saved=await reviews().updateOne({thread,author},{$setOnInsert:{author,subject,thread,stars:action.stars,text:action.text,created}},{upsert:true})
     if(!saved.upsertedCount)return r.code(409).send({error:'Already reviewed.'})
   }
   notify(author,subject)
   return {ok:true}
 })
}
