import {deliver} from './push.js'
import {io as connect} from 'socket.io-client'
import { createHmac } from 'node:crypto'
import { scan } from './reminders.js'
import sharp from 'sharp'
import { status } from './wallet.js'
test('India expiry boundary',()=>{
 const x={start:'2027-01-01',expiry:'2027-01-10'}
 assert.equal(status(x,Date.parse('2027-01-10T18:29:59Z')),'Expiring soon')
 assert.equal(status(x,Date.parse('2027-01-10T18:30:00Z')),'Expired')
})
import { test } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { randomUUID } from 'node:crypto'
import { buildApp } from './app.js'
import { installAuth } from './auth.js'

test('account lifecycle with isolated MongoDB', {skip:!process.env.TEST_MONGO_URI}, async t=>{
  await mongoose.connect(process.env.TEST_MONGO_URI!,{dbName:'shareoff_test_'+randomUUID()})
  const app = buildApp(()=>true)
  t.after(async()=>{await app.close(); await mongoose.connection.dropDatabase(); await mongoose.disconnect()})
  const origin = 'http://localhost:3000'
  let token = ''
  process.env.WALLET_KEY = randomUUID().replaceAll("-","").repeat(2)
  process.env.RAZORPAY_TEST_KEY_ID='rzp_test_fixture'
  process.env.RAZORPAY_TEST_KEY_SECRET=randomUUID()
  process.env.COMMISSION_BPS='1000'
  await installAuth(app,{origin,secret:randomUUID(),googleId:'test',
    mail:async(_,__,value)=>{token=value},
    sms:async(_,v)=>v===undefined || v==='123456',
    google:async()=>({sub:'123',email:'google@example.com',name:'Test'})})
  const call = (path:string,payload?:object,cookie='',source=origin) =>
    app.inject({url:'/api/v1/auth/'+path,method:payload?'POST':'GET',headers:{origin:source,cookie},payload})
  const login = {email:'test@example.com',password:randomUUID()}
  assert.equal((await call('register',{...login,name:'Sam'})).statusCode,200)
  assert.ok(token)
  const firstVerification = token
  const retry = await call('resend',login)
  assert.equal(retry.statusCode,200)
  assert.equal(token,firstVerification)
  await mongoose.connection.db!.collection('users').updateOne({email:login.email},{$set:{retryAt:new Date(0)}})
  assert.deepEqual((await call('resend',{...login,password:randomUUID()})).json(),retry.json())
  assert.equal(token,firstVerification)
  assert.deepEqual((await call('resend',login)).json(),retry.json())
  assert.notEqual(token,firstVerification)
  assert.equal((await call('verify',{token:firstVerification,password:login.password})).statusCode,401)
  assert.equal((await call('login',login)).statusCode,401)
  const verified = await call('verify',{token,password:login.password})
  assert.equal(verified.statusCode,200)
  assert.equal((await call('verify',{token,password:login.password})).statusCode,401)
  const cookies = (res:typeof verified)=>res.cookies.map(c=>c.name+'='+c.value).join('; ')
  const a = cookies(verified)
  assert.equal((await call('admin',undefined,a)).statusCode,403)
  assert.equal((await call('profile',{name:'Alex',role:'admin'},a)).statusCode,400)
  assert.equal((await call('profile',{name:'Alex'},a,'https://example.org')).statusCode,403)
  assert.equal((await call('profile',{name:'Alex'},a)).json().name,'Alex')
  const second = cookies(await call('login',login))
  const list = (await call('sessions',undefined,a)).json()
  assert.equal(list.length,2)
  await call('revoke',{id:list.find((s:{current:boolean})=>!s.current).id},a)
  assert.equal((await call('me',undefined,second)).statusCode,401)
  const refreshed = await call('refresh',{},a)
  assert.equal(refreshed.statusCode,200)
  assert.equal((await call('refresh',{},a)).statusCode,401)
  await call('forgot',{email:login.email})
  const reset = {token,password:randomUUID()}
  assert.equal((await call('reset',reset)).statusCode,200)
  assert.equal((await call('reset',reset)).statusCode,401)
  assert.equal((await call('me',undefined,cookies(refreshed))).statusCode,401)
  assert.equal((await call('login',login)).statusCode,401)
  const fresh = cookies(await call('login',{...login,password:reset.password}))
  assert.equal((await call('me',undefined,fresh)).statusCode,200)
  const other = cookies(await call('google',{credential:'mock'}))
  const wallet = (method:'POST'|'GET'|'DELETE'|'PUT',path='',payload?:object,cookie=fresh)=>
    app.inject({method,url:'/api/v1/coupons'+path,headers:{cookie,origin},payload})
  const image='data:image/png;base64,'+(await sharp({create:{width:2,height:2,channels:3,background:'blue'}}).png().toBuffer()).toString('base64')
  const data={title:'Test',brand:'Acme',category:'Food',code:'PRIVATE',start:'2020-01-01',expiry:'2099-12-31',
    type:'percent',value:10,minimum:0,cap:0,terms:'',notes:'',url:'',image}
  assert.equal((await wallet('GET','',undefined,'')).statusCode,401)
  assert.equal((await wallet('POST','',{...data,value:101})).statusCode,400)
  const saved=await wallet('POST','',data)
  assert.equal(saved.statusCode,200,saved.body)
  const path='/'+saved.json().id
  assert.equal((await wallet('GET')).json().items[0].code,'PRIVATE')
  assert.equal((await wallet('GET',path+'/image')).headers['content-type'],'image/webp')
  assert.equal((await wallet('GET','',undefined,other)).json().total,0)
  assert.equal((await wallet('GET',path+'/image',undefined,other)).statusCode,404)
  assert.equal((await wallet('PUT',path,data,other)).statusCode,404)
  assert.equal((await wallet('DELETE',path,undefined,other)).statusCode,404)
  assert.equal((await wallet('POST',path+'/redeem',{},other)).statusCode,404)
  assert.equal((await wallet('PUT',path,{...data,image:'',brand:'Fresh'})).statusCode,200)
  assert.equal((await wallet('GET','?brand=Fresh')).json().found,1)
  assert.equal((await wallet('GET',path+'/image')).statusCode,404)
  const settings={days:[7,3,1,0],time:'09:00',email:true,inbox:true}
  const pref='notifications/preferences'
  assert.equal((await call(pref,{...settings,time:'28:00'},fresh)).statusCode,400)
  assert.equal((await call(pref,settings,fresh)).statusCode,200)
  const notices=async(cookie=fresh)=>(await call('notifications',undefined,cookie)).json()
  const sent:string[]=[]
  const send=async(to:string,n:number,expiry:string,key:string)=>{sent.push(key)}
  await scan(new Date('2099-12-24T03:29:00Z'),send)
  assert.equal((await notices()).unread,0)
  const now=new Date('2099-12-24T03:30:00Z')
  await Promise.all([scan(now,send),scan(now,send)])
  assert.equal(sent.length,1)
  const notice=(await notices()).items[0]
  assert.equal((await notices(other)).unread,0)
  await call('notifications/read',{id:notice._id},other)
  assert.equal((await notices()).unread,1)
  await call('notifications/read',{id:notice._id},fresh)
  assert.equal((await notices()).unread,0)
  await scan(new Date('2099-12-28T03:30:00Z'),async()=>{throw Error('offline')})
  await scan(new Date('2099-12-28T03:36:00Z'),send)
  await scan(new Date('2099-12-30T03:30:00Z'),send)
  assert.equal(new Set(sent).size,3)
  assert.equal((await notices()).items.length,3)
  assert.equal((await wallet('POST',path+'/redeem',{})).statusCode,200)
  await scan(new Date('2099-12-31T03:30:00Z'),send)
  assert.equal(sent.length,3)
  assert.equal((await wallet('GET')).json().counts.Redeemed,1)
  assert.equal((await wallet('DELETE',path)).statusCode,200)
  const third=cookies(await call('otp',{phone:'+919111111111',otp:'123456'}))
  const shareData={...data,notes:'PERSONAL',url:'https://example.com/secret'}
  const coupon='/'+(await wallet('POST','',shareData)).json().id
  const share=(visibility:string)=>wallet('POST',coupon+'/share',{visibility,transferable:true})
  const privateId=(await share('private')).json().id
  const market=(id:string,action:string,cookie:string,body:object={})=>wallet('POST','/market/'+id+'/'+action,body,cookie)
  assert.equal((await wallet('GET','/market',undefined,'')).json().items.length,0)
  assert.equal((await market(privateId,'preview',other)).statusCode,200)
  assert.equal((await market(privateId,'withdraw',other)).statusCode,404)
  assert.equal((await market(privateId,'withdraw',fresh)).statusCode,200)
  assert.equal((await market(privateId,'claim',other)).statusCode,409)
  const id=(await share('public')).json().id
  assert.equal((await wallet('PUT',coupon,data)).statusCode,404)
  assert.equal((await wallet('POST',coupon+'/redeem',{})).statusCode,404)
  const publicFeed=await wallet('GET','/market?search=Acme',undefined,'')
  assert.equal(publicFeed.json().items[0].id,id)
  assert.doesNotMatch(publicFeed.body,/PRIVATE|PERSONAL|example.com|photo|owner/)
  assert.equal((await market(id,'save',other,{save:true})).statusCode,200)
  assert.equal((await wallet('GET','/market?view=saved',undefined,other)).json().items.length,1)
  assert.equal((await market(id,'report',other,{reason:'Suspicious terms'})).statusCode,200)
  assert.equal((await market(id,'claim',fresh)).statusCode,409)
  const claims=await Promise.all([other,third].map(c=>market(id,'claim',c)))
  assert.deepEqual(claims.map(x=>x.statusCode).sort(),[200,409])
  const winner=[other,third][claims.findIndex(x=>x.statusCode===200)]
  const gift=(await wallet('GET','',undefined,winner)).json().items[0]
  assert.equal(gift.code,'PRIVATE')
  assert.equal(gift.notes,'')
  assert.equal(gift.url,'')
  assert.equal(gift.hasImage,false)
  assert.equal((await wallet('GET')).json().total,0)
  let amount=5050
  const original=global.fetch
  t.after(()=>{global.fetch=original})
  global.fetch=async(url,init)=>{
    const id=init?.body?'order_'+randomUUID().replaceAll('-',''):String(url).split('/').at(-2)
    return Response.json(init?.body?{id,amount,currency:'INR'}:{items:[{id:'pay_demo',amount,amount_refunded:0,currency:'INR',order_id:id,status:'captured'}]})
  }
  const offer={title:'Grocery',amount}
  const sale=(await call('sandbox',offer,fresh)).json().id
  const reserve=(id:string,c:string)=>call('sandbox/'+id+'/reserve',{},c)
  assert.equal((await reserve(sale,fresh)).statusCode,409)
  const race=await Promise.all([other,third].map(c=>reserve(sale,c)))
  assert.deepEqual(race.map(x=>x.statusCode).sort(),[200,409])
  const i=race.findIndex(x=>x.statusCode===200)
  const buyer=[other,third][i],order=race[i].json()
  const check='sandbox/'+order.id+'/check'
  const proof={razorpay_order_id:order.provider,razorpay_payment_id:'pay_demo',razorpay_signature:'0'.repeat(64)}
  assert.equal((await call(check,proof,buyer)).statusCode,400)
  assert.equal((await call(check,{sync:true},fresh)).statusCode,404)
  proof.razorpay_signature=createHmac('sha256',process.env.RAZORPAY_TEST_KEY_SECRET).update(order.provider+'|pay_demo').digest('hex')
  amount++
  assert.equal((await call(check,proof,buyer)).json().state,'pending')
  amount--
  assert.equal((await call(check,proof,buyer)).json().state,'held')
  assert.equal((await call(check,proof,buyer)).json().state,'held')
  const history=async(c:string)=>(await call('sandbox',undefined,c)).json().orders
  assert.match((await history(buyer))[0].code,/^DEMO-/)
  const sales=await history(fresh)
  assert.equal(sales.length,1)
  assert.equal(sales[0].net,4545)
  assert.equal(sales[0].code,undefined)
  assert.equal((await call('sandbox/'+order.id+'/refund',{},buyer)).json().state,'refund_requested')
  const next=(await call('sandbox',offer,fresh)).json().id
  const late=(await reserve(next,buyer)).json()
  await mongoose.connection.db!.collection<{_id:string,until:Date}>('sandboxOffers').updateOne({_id:next},{$set:{until:new Date(0)}})
  assert.equal((await call('sandbox/'+late.id+'/check',{sync:true},buyer)).json().state,'review')
  assert.equal((await history(buyer))[0].code,undefined)
  await t.test('exchange lifecycle and concurrent acceptance',async()=>{
  const listSwap=async(cookie:string,code:string)=>{
    const created=await wallet('POST','',{...shareData,code},cookie)
    const listed=await wallet('POST','/'+created.json().id+'/share',{visibility:'exchange',transferable:true},cookie)
    assert.equal(listed.statusCode,200,listed.body)
    return listed.json().id as string
  }
  const swap=(cookie:string,body:object)=>wallet('POST','/exchanges',body,cookie)
  const a=await listSwap(fresh,'SWAP-A')
  const b=await listSwap(other,'SWAP-B')
  const c=await listSwap(third,'SWAP-C')
  const d=await listSwap(other,'SWAP-D')
  assert.equal((await market(a,'claim',other)).statusCode,409)
  const offer={action:'offer',give:a,want:b}
  const first=await swap(fresh,offer)
  assert.equal(first.statusCode,200,first.body)
  assert.equal((await swap(fresh,offer)).statusCode,409)
  const id1=first.json().id
  assert.equal((await swap(third,{action:'accept',id:id1})).statusCode,409)
  assert.equal((await swap(fresh,{action:'cancel',id:id1})).statusCode,200)
  const second=(await swap(fresh,offer)).json().id
  assert.equal((await swap(other,{action:'reject',id:second})).statusCode,200)
  const originalOffer=(await swap(fresh,offer)).json().id
  const counter=await swap(other,{action:'counter',id:originalOffer,give:d})
  assert.equal(counter.statusCode,200,counter.body)
  const competing=await swap(third,{action:'offer',give:c,want:a})
  const results=await Promise.all([counter,competing].map(x=>swap(fresh,{action:'accept',id:x.json().id})))
  assert.deepEqual(results.map(x=>x.statusCode).sort(),[200,409])
  const won=results[0].statusCode===200
  const codes=async(cookie:string)=>(await wallet('GET','',undefined,cookie)).json().items.map((x:{code:string})=>x.code)
  assert.deepEqual(await codes(fresh),[won?'SWAP-D':'SWAP-C'])
  assert.ok((await codes(won?other:third)).includes('SWAP-A'))
  assert.ok((await codes(won?third:other)).includes(won?'SWAP-C':'SWAP-D'))
  const history=await wallet('GET','/exchanges',undefined,fresh)
  assert.doesNotMatch(history.body,/SWAP-|PERSONAL|example.com/)
  const accepted=history.json().history.filter((x:{state:string})=>x.state==='accepted')
  assert.equal(accepted.length,1)
  const thread=accepted[0].id
  const peer=won?other:third,outsider=won?third:other
  const endpoint='inbox/'+thread
  const read=(cookie:string)=>call('inbox?id='+thread,undefined,cookie)
  assert.equal((await read(outsider)).statusCode,404)
  assert.equal((await call(endpoint,{type:'send',text:'oops'},outsider)).statusCode,404)
  const url=await app.listen({port:0,host:'127.0.0.1'})
  const socket=connect(url,{path:'/api/v1/events',addTrailingSlash:false,transports:['polling'],
    extraHeaders:{cookie:peer,origin},reconnection:false})
  try{
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Socket timeout')),5000)
      socket.once('connect_error',reject)
      socket.once('connect',()=>{clearTimeout(timer);resolve()})
    })
    const event=new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('No inbox notification')),5000)
      socket.once('inbox-changed',()=>{clearTimeout(timer);resolve()})
    })
    const [sentMessage]=await Promise.all([call(endpoint,{type:'send',text:'Thank you'},fresh),event])
    assert.equal(sentMessage.statusCode,200)
  }finally{socket.close()}
  const inbox=(await read(peer)).json()
  assert.equal(inbox.threads.find((x:{id:string})=>x.id===thread).unread,1)
  assert.equal(inbox.messages[0].text,'Thank you')
  await call(endpoint,{type:'read',ids:[inbox.messages[0].id]},peer)
  assert.equal((await read(fresh)).json().messages[0].read,true)
  const review={type:'review',stars:5,text:'Smooth exchange'}
  assert.equal((await call('inbox/'+id1,review,fresh)).statusCode,403)
  assert.equal((await call(endpoint,review,fresh)).statusCode,200)
  assert.equal((await call(endpoint,review,fresh)).statusCode,409)
  assert.equal((await read(fresh)).json().threads.find((x:{id:string})=>x.id===thread).rating.average,5)
  assert.equal((await call(endpoint,{type:'block'},peer)).statusCode,200)
  assert.equal((await call(endpoint,{type:'send',text:'blocked'},fresh)).statusCode,403)
  assert.equal((await call(endpoint,{type:'report',reason:'Test report'},peer)).statusCode,200)
  assert.equal((await call(endpoint,{type:'unblock'},peer)).statusCode,200)
  assert.equal((await call(endpoint,{type:'send',text:'Back'},fresh)).statusCode,200)
  const complaint={thread,reason:'Coupon rejected at checkout',image}
  assert.equal((await call('cases',complaint,outsider)).statusCode,404)
  const opened=await call('cases',complaint,fresh)
  assert.equal(opened.statusCode,200,opened.body)
  const route='cases/'+opened.json().id
  assert.equal((await call('cases',complaint,fresh)).statusCode,409)
  assert.equal((await call(route+'/image',undefined,peer)).statusCode,404)
  assert.equal((await call(route+'/image',undefined,fresh)).statusCode,200)
  const action=(cookie:string,action:string)=>call(route,{action,reason:'Test moderator decision'},cookie)
  assert.equal((await action(peer,'upheld')).statusCode,403)
  const moderator=(await mongoose.connection.db!.collection<{_id:string,google?:string,phone?:string}>('users').findOne(outsider===other?{google:'123'}:{phone:'+919111111111'}))!._id
  await mongoose.connection.db!.collection<{_id:string,role:string}>('users').updateOne({_id:moderator},{$set:{role:'admin'}})
  assert.equal((await action(outsider,'upheld')).statusCode,200)
  assert.equal((await action(outsider,'dismissed')).statusCode,409)
  assert.equal((await action(outsider,'restrict')).statusCode,200)
  assert.equal((await swap(peer,offer)).statusCode,403)
  assert.equal((await action(outsider,'restore')).statusCode,200)
  assert.equal((await call('cases',undefined,outsider)).json().audit.length,3)
  const manage=(cookie:string,body:object)=>call('console',body,cookie)
  await manage(fresh,{action:'apply',name:'Demo merchant'})
  const company=(await call('console',undefined,fresh)).json().account._id
  assert.equal((await manage(fresh,{action:'approve',id:company})).statusCode,403)
  assert.equal((await manage(outsider,{action:'approve',id:company})).statusCode,200)
  const item={title:'Sample deal',brand:'Example',category:'Food',terms:'Test only',expiry:'2099-01-01',url:'https://example.org/',sponsored:false}
  const dealId=(await manage(fresh,{action:'submit',item})).json().id
  assert.equal((await call('deals')).json().items.length,0)
  assert.equal((await manage(outsider,{action:'publish',id:dealId})).statusCode,200)
  assert.equal((await call('visit/'+dealId,{})).json().url,item.url)
  const conversion={action:'conversion',id:dealId,reference:'test-ref',paise:123}
  assert.equal((await manage(outsider,conversion)).statusCode,200)
  assert.equal((await manage(outsider,conversion)).statusCode,409)
  assert.equal((await manage(outsider,{action:'grant',id:company})).statusCode,200)
  assert.equal((await call('favorite',{brand:'Example',save:true},fresh)).statusCode,200)
  })
  process.env.VAPID_PUBLIC_KEY='public-test'
  process.env.VAPID_PRIVATE_KEY='private-test'
  process.env.VAPID_SUBJECT='mailto:fixture@example.org'
  const subscription={endpoint:'https://fcm.googleapis.com/test',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}}
  assert.equal((await call('push',{...subscription,endpoint:'https://example.org/test'},fresh)).statusCode,400)
  assert.equal((await call('push',subscription,fresh)).statusCode,200)
  assert.equal((await call('push',undefined,other)).json().enabled,false)
  const uid=(await mongoose.connection.db!.collection('pushSubscriptions').findOne({}))!.owner
  let deliveries=0
  const simulate:typeof import('web-push').sendNotification=async()=>{deliveries++;return {statusCode:201,headers:{},body:''}}
  await deliver(uid,'one',simulate)
  await deliver(uid,'one',simulate)
  assert.equal(deliveries,1)
  await call('logout',{},fresh)
  await deliver(uid,'two',simulate)
  assert.equal(deliveries,1)
  assert.equal((await call('me',undefined,fresh)).statusCode,401)
  const phone = '+919000000000'
  assert.equal((await call('sms',{phone})).statusCode,200)
  assert.equal((await call('otp',{phone,otp:'000000'})).statusCode,401)
  assert.equal((await call('otp',{phone,otp:'123456'})).statusCode,200)
  assert.equal((await call('google',{credential:'mock'})).statusCode,200)
})
