import assert from 'node:assert/strict'
import {randomBytes,createHmac} from 'node:crypto'
import {hash} from 'argon2'
import mongoose from 'mongoose'
import {buildApp} from './src/app.ts'
import {installAuth} from './src/auth.ts'

const {MONGODB_URI:uri,WALLET_KEY:key,DEMO_PASSWORD:password,NODE_ENV}=process.env
if(NODE_ENV==='production'||!/^mongodb:\/\/(127\.0\.0\.1|localhost):2701[78]\/shareoff_demo(?:\?replicaSet=rs0)?$/.test(uri||''))
 throw Error('Use a local replica set on port 27017 or 27018 with database shareoff_demo in development only')
if(!/^[a-f0-9]{64}$/i.test(key||'')||!password||password.length<16||password.length>128||password===key)
 throw Error('Set a 64-hex WALLET_KEY and separate 16–128 character DEMO_PASSWORD')
const origin='http://localhost:3000'
const id=()=>randomBytes(32).toString('hex')
const stamp=createHmac('sha256',key).update('shareoff-demo-v1').digest('hex')
const day=n=>new Date(Date.now()+19800000+n*86400000).toISOString().slice(0,10)
const names=['Ananya','Kiran','Meera','Arjun','Neha','Ravi','Isha','Vivek','Priya','Rahul','Divya','Sahil','Kavya','Nikhil','Asha','Amit','Riya','Teja','Leela','Varun']
const shops=[
 ['Mango Basket','Grocery','Fresh produce','Orders over ₹499'],
 ['Chai Junction','Food','Weekend brunch','Dine-in only'],
 ['Trail Ticket','Travel','Intercity bus fares','One passenger per booking'],
 ['Cotton Lane','Fashion','Summer essentials','Excludes clearance items'],
 ['Pixel Cart','Electronics','Desk accessories','Selected accessories only']
]
const users=[]
for(const [kind,labels] of [['customer',names],['merchant',shops.map(x=>x[0])],['admin',['Demo Reviewer','Demo Manager']]]){
 for(const [i,name] of labels.entries())users.push({_id:id(),name,email:kind+String(i+1).padStart(2,'0')+'@example.test',
  role:kind==='admin'?'admin':'user',verified:true,version:0})
}
const app=buildApp(()=>true)
const cookies=[]
async function call(i,path,payload){
 const res=await app.inject({method:payload?'POST':'GET',url:'/api/v1/'+path,payload,
   remoteAddress:'127.0.0.'+(i+1),headers:{origin,cookie:cookies[i]||''}})
 assert.equal(res.statusCode,200,path+' returned '+res.statusCode)
 if(path==='auth/login')cookies[i]=res.cookies.map(x=>x.name+'='+x.value).join('; ')
 return res.json()
}
async function login(i){await call(i,'auth/login',{email:users[i].email,password})}
const consoleAction=(i,action,extra)=>call(i,'auth/console',{action,...extra})
const swap=(i,action,extra)=>call(i,'coupons/exchanges',{action,...extra})
await mongoose.connect(uri,{serverSelectionTimeoutMS:5000})
const db=mongoose.connection.db
const markers=db.collection('demoSetup')
try{
 assert.equal(db.databaseName,'shareoff_demo')
 assert.ok((await db.command({hello:1})).setName,'MongoDB replica set required')
 const existing=await markers.findOne({_id:'v1'})
 if(existing){
   assert.equal(existing.state,'ready','Incomplete demo detected. Inspect it before retrying.')
   if(existing.stamp!==stamp)throw Error('Use the original WALLET_KEY')
   console.log('Demo already initialized. No records changed.')
 }else{
   for(const {name} of await db.listCollections({},{nameOnly:true}).toArray()){
     if(!name.startsWith('system.')&&await db.collection(name).findOne({},{projection:{_id:1}}))
       throw Error('Refusing to seed a nonempty database')
   }
   await markers.insertOne({_id:'v1',state:'building',stamp})
   await installAuth(app,{origin,secret:id(),googleId:undefined,google:undefined,sms:undefined,mail:undefined})
   for(const u of users)await db.collection('users').insertOne({...u,password:await hash(password)})
   for(let i=0;i<users.length;i++)await login(i)
   const trades=[]
   for(let i=0;i<20;i++){
     const ids=[]
     for(let j=0;j<8;j++){
       const [brand,category,title,terms]=shops[(i+j)%5]
       const expiry=[14,21,28,10,7,1,-2,30][j]
       const {id:coupon}=await call(i,'coupons',{brand,category,title:title+' · '+(j+1),terms,
         type:j%2?'fixed':'percent',value:j%2?50+10*i:10+5*(i%4),minimum:499,cap:j%2?0:200,
         start:day(-14),expiry:day(expiry),url:'https://example.org/',notes:'Demo only',
         code:'DEMO-'+i+'-'+j+'-'+randomBytes(4).toString('hex')})
       if(j<2||(j===2&&i<10)||j===3||j===4){
         const {id:listing}=await call(i,'coupons/'+coupon+'/share',{visibility:j<3?'public':'exchange',transferable:true})
         if(j>=3)ids.push(listing)
       }
       if(j===7)await call(i,'coupons/'+coupon+'/redeem',{})
     }
     trades.push(ids)
   }
   for(let i=0;i<20;i++){
     const peer=(i+1)%20
     const {id:thread}=await swap(i,'offer',{give:trades[i][0],want:trades[peer][1]})
     const path='auth/inbox/'+thread
     await call(i,path,{type:'send',text:'Can you confirm whether the offer has a minimum spend?'})
     await call(peer,path,{type:'send',text:'Yes, the minimum order is ₹499.'})
     if(i<5){
       await swap(peer,'accept',{id:thread})
       await call(i,path,{type:'review',stars:i%2?4:5,text:'Quick exchange and clear communication.'})
       if(i<2)await call(peer,'auth/cases',{thread,reason:'Demo case for checking merchant restrictions.'})
     }else if(i<8)await swap(peer,'reject',{id:thread})
     else if(i<10)await swap(i,'cancel',{id:thread})
   }
   for(let i=0;i<5;i++){
     const [brand,category,title,terms]=shops[i]
     const index=20+i
     await consoleAction(index,'apply',{name:brand})
     await consoleAction(25,'approve',{id:users[index]._id})
     for(let j=0;j<4;j++){
       const {id:deal}=await consoleAction(index,'submit',{item:{brand,category,terms,title:title+' · '+(10+j*5)+'% off',
         url:'https://example.org/?demo='+i+'-'+j,sponsored:j===0,expiry:day(10+j)}})
       if(j===3)continue
       await consoleAction(25,'publish',{id:deal})
       await call(i,'auth/visit/'+deal,{})
       if(!j)await consoleAction(26,'conversion',{id:deal,reference:'demo-'+i,paise:2500+i*500})
     }
   }
   await consoleAction(26,'grant',{id:users[0]._id})
   const wallet=await call(0,'coupons')
   assert.equal(wallet.total,8)
   assert.ok(wallet.items.every(x=>x.code.startsWith('DEMO-')))
   assert.equal((await call(25,'auth/console')).admin,true)
   assert.equal((await call(20,'auth/console')).offers.length,4)
   assert.equal((await call(0,'auth/deals')).items.length,15)
   for(const [collection,count] of Object.entries({users:27,merchants:5,coupons:160,exchanges:20,messages:40,reviews:5,disputes:2,deals:20,affiliateConversions:5}))
     assert.equal(await db.collection(collection).countDocuments(),count,collection)
   assert.equal(await db.collection('coupons').countDocuments({'listing.visibility':'public'}),50)
   assert.equal(await db.collection('exchanges').countDocuments({state:'pending'}),10)
   for(let i=0;i<users.length;i++)await call(i,'auth/logout',{})
   await markers.updateOne({_id:'v1'},{$set:{state:'ready'}})
   console.log('Demo verified: 27 accounts, 160 coupons, 50 public listings, 20 trades, 20 deals.')
 }
}finally{
 await app.close()
 await mongoose.disconnect()
}
