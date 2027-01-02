import {ratings} from './community.js'
import { exchanges } from './exchanges.js'
import {createHmac} from 'node:crypto'
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto'
import type {FastifyInstance,FastifyRequest} from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import mongoose from 'mongoose'
import sharp from 'sharp'
import {z} from 'zod'

const text=(max:number)=>z.string().trim().max(max)
const fields=z.object({
 title:text(100).min(1),brand:text(80).min(1),category:text(50).min(1),code:text(256).min(1),
 type:z.enum(['percent','fixed']),value:z.number().positive().max(10000000),
 minimum:z.number().nonnegative().max(1e9),cap:z.number().nonnegative().max(1e9),
 start:z.iso.date(),expiry:z.iso.date(),terms:text(2000),notes:text(1000),
 url:z.union([z.literal(''),z.url({protocol:/^https$/}).max(2048)]),
 image:z.string().max(2800000).optional()
}).strict().refine(x=>x.start<=x.expiry && (x.type==='fixed'||x.value<=100))
export type Row=Omit<z.infer<typeof fields>,'image'> & {_id:string,owner:string,photo?:string,redeemed?:string,created:string,received?:boolean,fingerprint?:string,
 listing?:{id:string,visibility:'public'|'private'|'exchange',created:string,hidden?:boolean}}
const day=(now:number)=>new Date(now+19800000).toISOString().slice(0,10)
export function status(x:Pick<Row,'start'|'expiry'|'redeemed'>,now=Date.now()){
 return x.redeemed?'Redeemed':x.expiry<day(now)?'Expired':x.start>day(now)?'Upcoming':x.expiry<=day(now+7*86400000)?'Expiring soon':'Active'
}
export async function wallet(app:FastifyInstance,origin:string,ownerOf:(q:FastifyRequest)=>Promise<string|undefined>){
 const rows=mongoose.connection.db!.collection<Row>('coupons')
 await rows.createIndex({owner:1,expiry:1,_id:1})
 const key=Buffer.from(process.env.WALLET_KEY||'','hex')
 function seal(data:Buffer,aad:string){
   const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv)
   c.setAAD(Buffer.from(aad))
   return Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()]).toString('base64')
 }
 function open(data:string,aad:string){
   const b=Buffer.from(data,'base64'),c=createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
   c.setAAD(Buffer.from(aad));c.setAuthTag(b.subarray(-16))
   return Buffer.concat([c.update(b.subarray(12,-16)),c.final()])
 }
 await app.register(async api=>{
   await api.register(cookie)
   await api.register(rateLimit,{max:120,timeWindow:60000})
   await rows.createIndex({fingerprint:1},{unique:true,sparse:true})
   await rows.createIndex({'listing.id':1},{unique:true,sparse:true})
   const db=mongoose.connection.db!
   const wishes=db.collection<{owner:string,id:string}>('wishlists')
   const reports=db.collection<{owner:string,id:string,reason:string,created:Date}>('listingReports')
   for(const c of [wishes,reports])await c.createIndex({owner:1,id:1},{unique:true})
   const owners=new WeakMap<FastifyRequest,string>()
   const filter=(q:FastifyRequest)=>({owner:owners.get(q)!,_id:z.uuid().parse((q.params as {id:string}).id)})
   api.addHook('onRequest',async(q,r)=>{
     r.header('Cache-Control','private, no-store')
     if(q.method!=='GET'&&q.headers.origin!==origin)return r.code(403).send({error:'Invalid origin'})
     const owner=await ownerOf(q)
     if(!owner && q.method==='GET' && q.routeOptions.url==='/api/v1/coupons/market')return
     if(!owner)return r.code(401).send({error:'Sign in to open your wallet.'})
     if(key.length!==32)return r.code(503).send({error:'Wallet encryption key is not configured.'})
     if(q.method==='POST' && /\/(share|claim|exchanges)$/.test((q.routeOptions.url||'')) &&
       await db.collection<{_id:string,restricted:boolean}>('users').findOne({_id:owner,restricted:true}))
       return r.code(403).send({error:'Trading restricted. Contact support.'})
     owners.set(q,owner)
   })
   api.setErrorHandler((e:Error & {statusCode?:number},q,r)=>{
     const n=e instanceof z.ZodError?400:e.statusCode||500
     r.code(n).send({error:n===400?'Check coupon fields, dates and discount.':'Wallet request failed.'})
   })
   const valid=()=>({start:{$lte:day(Date.now())},expiry:{$gte:day(Date.now())},redeemed:{$exists:false as const}})
   const live=()=>({...valid(),'listing.hidden':{$ne:true}})
   const listingId=(q:FastifyRequest)=>z.uuid().parse((q.params as {id:string}).id)
   const card=(x:Row,owner?:string)=>({
     id:x.listing!.id,title:x.title,brand:x.brand,category:x.category,expiry:x.expiry,
     type:x.type,value:x.value,minimum:x.minimum,cap:x.cap,terms:x.terms,
     mine:x.owner===owner,visibility:x.listing!.visibility,hidden:!!x.listing!.hidden
   })
   await exchanges(api,owners,day,open,seal)
   api.post('/:id/share',async(q,r)=>{
     const {visibility}=z.object({visibility:z.enum(['public','private','exchange']),transferable:z.literal(true)}).strict().parse(q.body)
     const where={...filter(q),...valid(),listing:{$exists:false as const},received:{$ne:true}}
     const x=await rows.findOne(where)
     if(!x)return r.code(409).send({error:'Coupon unavailable for sharing.'})
     const code=open(x.code,x.owner+x._id).toString().toLowerCase()
     if([x.title,x.brand,x.category,x.terms].some(v=>v.toLowerCase().includes(code)))
       return r.code(400).send({error:'Remove your code from visible fields before sharing.'})
     const fingerprint=createHmac('sha256',key).update(code).digest('hex')
     const listing={id:randomUUID(),visibility,created:new Date().toISOString()}
     try{
       const result=await rows.updateOne({...where,code:x.code},{$set:{listing,fingerprint}})
       if(result.modifiedCount)return listing
     }catch(e){if((e as {code?:number}).code!==11000)throw e}
     return r.code(409).send({error:'Already shared or changed. Refresh your wallet.'})
   })
   api.get('/market',async(q,r)=>{
     const owner=owners.get(q)
     const {view,page,search,category,brand}=z.object({
       view:z.enum(['public','mine','saved']).default('public'),page:z.coerce.number().int().min(1).max(10000).default(1),
       search:text(80).default(''),brand:text(80).default(''),category:text(50).default('')
     }).parse(q.query)
     if(view!=='public'&&!owner)return r.code(401).send({error:'Sign in required'})
     const saved=owner?await wishes.distinct('id',{owner}):[]
     const scope=view==='mine'?{owner:owner!,'listing.id':{$exists:true}}:
       {...live(),'listing.visibility':'public' as const,...(view==='saved'?{'listing.id':{$in:saved}}:{})}
     const pattern=new RegExp(search.replace(/[^a-zA-Z0-9 ]/g,c=>'\\'+c),'i')
     const where={...scope,...(brand?{brand}:{}),...(category?{category}:{}),
       ...(search?{$or:[{title:pattern},{brand:pattern},{category:pattern}]}:{})}
     const list=await rows.find(where,{projection:{photo:0,code:0,notes:0,url:0}}).sort({expiry:1,_id:1}).skip((page-1)*12).limit(13).toArray()
     const scores=await ratings(list.map(x=>x.owner))
     return {signedIn:!!owner,more:list.length>12,items:list.slice(0,12).map(x=>({...card(x,owner),rating:scores.get(x.owner),saved:saved.includes(x.listing!.id)}))}
   })
   api.post('/market/:id/preview',async(q,r)=>{
     const x=await rows.findOne({...live(),'listing.id':listingId(q),'listing.visibility':'private'})
     return x?card(x,owners.get(q)):r.code(404).send({error:'This link is no longer available.'})
   })
   api.post('/market/:id/withdraw',async(q,r)=>{
     const result=await rows.updateOne({owner:owners.get(q)!,'listing.id':listingId(q)},{$unset:{listing:'',fingerprint:''}})
     if(!result.modifiedCount)return r.code(404).send({error:'Listing unavailable.'})
     return {ok:true}
   })
   api.post('/market/:id/claim',async(q,r)=>{
     const owner=owners.get(q)!
     const where={...live(),'listing.visibility':{$in:['public' as const,'private' as const]},'listing.id':listingId(q),owner:{$ne:owner}}
     const x=await rows.findOne(where)
     if(x && !await db.collection<{_id:string,restricted:boolean}>('users').findOne({_id:x.owner,restricted:true})){
       const code=seal(open(x.code,x.owner+x._id),owner+x._id)
       const result=await rows.updateOne({...where,_id:x._id,code:x.code},{
         $set:{owner,code,received:true,notes:'',url:'',created:new Date().toISOString()},
         $unset:{listing:'',photo:''}
       })
       if(result.modifiedCount)return {ok:true}
     }
     return r.code(409).send({error:'Already claimed or unavailable.'})
   })
   api.post('/market/:id/save',async(q,r)=>{
     const id=listingId(q),owner=owners.get(q)!
     const {save}=z.object({save:z.boolean()}).parse(q.body)
     if(!save)await wishes.deleteOne({id,owner})
     else{
       if(!await rows.findOne({...live(),'listing.id':id,'listing.visibility':'public'}))return r.code(404).send({error:'Listing unavailable.'})
       await wishes.updateOne({id,owner},{$setOnInsert:{id,owner}},{upsert:true})
     }
     return {ok:true}
   })
   api.post('/market/:id/report',async(q,r)=>{
     const id=listingId(q),owner=owners.get(q)!
     const {reason}=z.object({reason:text(300).min(3)}).parse(q.body)
     if(!await rows.findOne({...live(),'listing.id':id,owner:{$ne:owner}}))return r.code(404).send({error:'Listing unavailable.'})
     await reports.updateOne({id,owner},{$set:{reason,created:new Date()}},{upsert:true})
     return {ok:true}
   })
   api.get('/',async q=>{
     const {page,search,brand,category,state,sort}=z.object({
       page:z.coerce.number().int().min(1).max(100000).default(1),search:text(100).default(''),
       brand:text(80).default(''),category:text(50).default(''),state:text(20).default(''),sort:z.enum(['asc','desc']).default('asc')
     }).parse(q.query)
     const owner=owners.get(q)!,now=Date.now()
     const base={owner}
     const all=await rows.find(base,{projection:{start:1,expiry:1,redeemed:1,brand:1,category:1,title:1}}).sort({expiry:sort==='asc'?1:-1,_id:1}).toArray()
     const counts:Record<string,number>={}
     const matches=all.filter(x=>{
       const s=status(x,now);counts[s]=(counts[s]||0)+1
       return (!state||state===s)&&(!brand||x.brand===brand)&&(!category||x.category===category)&&
        [x.title,x.brand,x.category].some(v=>v.toLowerCase().includes(search.toLowerCase()))
     })
     const ids=matches.slice((page-1)*12,page*12).map(x=>x._id)
     const list=await rows.find({owner,_id:{$in:ids}},{projection:{owner:1,title:1,brand:1,category:1,code:1,type:1,value:1,minimum:1,cap:1,start:1,expiry:1,terms:1,notes:1,url:1,created:1,redeemed:1,received:1,listing:1,hasImage:{$ne:[{$type:'$photo'},'missing']}}}).sort({expiry:sort==='asc'?1:-1,_id:1}).toArray()
     return {counts,total:all.length,found:matches.length,brands:[...new Set(all.map(x=>x.brand))].sort(),categories:[...new Set(all.map(x=>x.category))].sort(),
       items:list.map(({owner,_id,code,...x})=>({...x,id:_id,status:status(x,now),code:open(code,owner+_id).toString()}))}
   })
   for(const method of ['POST','PUT'] as const)api.route({method,url:method==='POST'?'/':'/:id',bodyLimit:3000000,handler:async(q,r)=>{
     const {image,code,...rest}=fields.parse(q.body)
     const id=method==='POST'?{owner:owners.get(q)!,_id:randomUUID()}:filter(q)
     const aad=id.owner+id._id
     let photo:string|undefined
     if(image){
       const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image)
       if(!match)return r.code(400).send({error:'Choose a PNG, JPEG or WebP.'})
       try{
         const input=sharp(Buffer.from(match[2],'base64'),{limitInputPixels:16000000})
         if((await input.metadata()).format!==match[1])throw Error()
         photo=seal(await input.rotate().resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).webp().toBuffer(),aad+'photo')
       }catch{return r.code(400).send({error:'Invalid or oversized image.'})}
     }
     const data={...rest,code:seal(Buffer.from(code),aad),...(photo?{photo}:{})}
     if(method==='POST')await rows.insertOne({...id,...data,created:new Date().toISOString()})
     else if(!(await rows.updateOne({...id,listing:{$exists:false}},{$set:data,...(image===''?{$unset:{photo:'' as const}}:{})})).matchedCount)return r.code(404).send({error:'Coupon not found.'})
     return {id:id._id}
   }})
   api.get('/:id/image',async(q,r)=>{
     const id=filter(q),x=await rows.findOne(id,{projection:{photo:1}})
     if(!x?.photo)return r.code(404).send({error:'Image not found.'})
     return r.type('image/webp').send(open(x.photo,id.owner+id._id+'photo'))
   })
   api.post('/:id/redeem',async(q,r)=>{
     const today=day(Date.now())
     const result=await rows.updateOne({...filter(q),listing:{$exists:false},redeemed:{$exists:false},start:{$lte:today},expiry:{$gte:today}},{$set:{redeemed:new Date().toISOString()}})
     if(!result.modifiedCount)return r.code(404).send({error:'Coupon unavailable.'})
     return {ok:true}
   })
   api.delete('/:id',async(q,r)=>{
     if(!(await rows.deleteOne({...filter(q),listing:{$exists:false}})).deletedCount)return r.code(404).send({error:'Coupon not found.'})
     return {ok:true}
   })
 },{prefix:'/api/v1/coupons'})
}
