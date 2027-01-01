import { spawn } from 'node:child_process'
import { Queue, QueueEvents } from 'bullmq'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const connection={host:'127.0.0.1',port:6379}
const queue=new Queue('shareoff-expiry',{connection})
const events=new QueueEvents('shareoff-expiry',{connection})
const child=spawn(process.execPath,['dist/worker.js'],{stdio:'inherit'})
try {
  await events.waitUntilReady()
  for(let i=0;i<40 && !await queue.getJobScheduler('scan-every-minute');i++) await sleep(250)
  assert.ok(await queue.getJobScheduler('scan-every-minute'))
  const job=await queue.add('scan',{})
  await job.waitUntilFinished(events,15000)
  assert.equal(await job.getState(),'completed')
} finally {
  child.kill('SIGTERM')
  await events.close()
  await queue.close()
}
