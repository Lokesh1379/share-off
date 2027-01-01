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
  await installAuth(app,{origin,secret:randomUUID(),googleId:'test',
    mail:async(_,__,value)=>{token=value},
    sms:async(_,v)=>v===undefined || v==='123456',
    google:async()=>({sub:'123',email:'google@example.com',name:'Test'})})
  const call = (path:string,payload?:Record<string,string>,cookie='',source=origin) =>
    app.inject({url:'/api/v1/auth/'+path,method:payload?'POST':'GET',headers:{origin:source,cookie},payload})
  const login = {email:'test@example.com',password:randomUUID()}
  assert.equal((await call('register',{...login,name:'Sam'})).statusCode,200)
  assert.ok(token)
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
  await call('logout',{},fresh)
  assert.equal((await call('me',undefined,fresh)).statusCode,401)
  const phone = '+919000000000'
  assert.equal((await call('sms',{phone})).statusCode,200)
  assert.equal((await call('otp',{phone,otp:'000000'})).statusCode,401)
  assert.equal((await call('otp',{phone,otp:'123456'})).statusCode,200)
  assert.equal((await call('google',{credential:'mock'})).statusCode,200)
})
