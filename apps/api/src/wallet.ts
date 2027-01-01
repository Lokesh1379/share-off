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
type Row=Omit<z.infer<typeof fields>,'image'> & {_id:string,owner:string,photo?:string,redeemed?:string,created:string}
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
   const owners=new WeakMap<FastifyRequest,string>()
   const filter=(q:FastifyRequest)=>({owner:owners.get(q)!,_id:z.uuid().parse((q.params as {id:string}).id)})
   api.addHook('onRequest',async(q,r)=>{
     r.header('Cache-Control','private, no-store')
     if(q.method!=='GET'&&q.headers.origin!==origin)return r.code(403).send({error:'Invalid origin'})
     const owner=await ownerOf(q)
     if(!owner)return r.code(401).send({error:'Sign in to open your wallet.'})
     if(key.length!==32)return r.code(503).send({error:'Wallet encryption key is not configured.'})
     owners.set(q,owner)
   })
   api.setErrorHandler((e:Error & {statusCode?:number},q,r)=>{
     const n=e instanceof z.ZodError?400:e.statusCode||500
     r.code(n).send({error:n===400?'Check coupon fields, dates and discount.':'Wallet request failed.'})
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
     const list=await rows.find({owner,_id:{$in:ids}},{projection:{owner:1,title:1,brand:1,category:1,code:1,type:1,value:1,minimum:1,cap:1,start:1,expiry:1,terms:1,notes:1,url:1,created:1,redeemed:1,hasImage:{$ne:[{$type:'$photo'},'missing']}}}).sort({expiry:sort==='asc'?1:-1,_id:1}).toArray()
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
     else if(!(await rows.updateOne(id,{$set:data,...(image===''?{$unset:{photo:'' as const}}:{})})).matchedCount)return r.code(404).send({error:'Coupon not found.'})
     return {id:id._id}
   }})
   api.get('/:id/image',async(q,r)=>{
     const id=filter(q),x=await rows.findOne(id,{projection:{photo:1}})
     if(!x?.photo)return r.code(404).send({error:'Image not found.'})
     return r.type('image/webp').send(open(x.photo,id.owner+id._id+'photo'))
   })
   api.post('/:id/redeem',async(q,r)=>{
     const today=day(Date.now())
     const result=await rows.updateOne({...filter(q),redeemed:{$exists:false},start:{$lte:today},expiry:{$gte:today}},{$set:{redeemed:new Date().toISOString()}})
     if(!result.modifiedCount)return r.code(404).send({error:'Coupon unavailable.'})
     return {ok:true}
   })
   api.delete('/:id',async(q,r)=>{
     if(!(await rows.deleteOne(filter(q))).deletedCount)return r.code(404).send({error:'Coupon not found.'})
     return {ok:true}
   })
 },{prefix:'/api/v1/coupons'})
}
