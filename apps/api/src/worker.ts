import mongoose from 'mongoose'
import { Queue, Worker } from 'bullmq'
import { indexes,scan } from './reminders.js'

if(!process.env.MONGODB_URI)throw Error('Missing MONGODB_URI')
await mongoose.connect(process.env.MONGODB_URI)
await indexes()
if(process.argv.includes('--once')){
  try {await scan()} finally {await mongoose.disconnect()}
}else{
  const url=new URL(process.env.REDIS_URL||'redis://localhost:6379')
  const connection={host:url.hostname,port:Number(url.port||6379),username:decodeURIComponent(url.username)||undefined,
    password:decodeURIComponent(url.password)||undefined,db:Number(url.pathname.slice(1)||0),
    ...(url.protocol==='rediss:'?{tls:{}}:{})}
  const queue=new Queue('shareoff-expiry',{connection})
  await queue.upsertJobScheduler('scan-every-minute',{every:60000},{name:'scan',opts:{removeOnComplete:20,removeOnFail:50}})
  const worker=new Worker('shareoff-expiry',async()=>scan(),{connection})
  worker.on('failed',()=>console.error('Expiry scan failed'))
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
    await worker.close()
    await queue.close()
    await mongoose.disconnect()
  })
}
