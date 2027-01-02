import {test} from 'node:test'
import assert from 'node:assert/strict'
import {deploymentErrors,transactionsAvailable} from './deployment.js'
const env={APP_ORIGIN:'https://example.org',AUTH_SECRET:'a'.repeat(48),WALLET_KEY:'b'.repeat(64),
 MONGODB_URI:'mongodb://localhost/test',GOOGLE_CLIENT_ID:'demo'}
test('production configuration rejects incomplete or unsafe settings without exposing values',()=>{
 assert.deepEqual(deploymentErrors(env),[])
 for(const change of [{APP_ORIGIN:'http://example.org'},{PORT:'0'},{WALLET_KEY:'bad'},
 {AUTH_SECRET:env.WALLET_KEY},{MONGODB_URI:''},{GOOGLE_CLIENT_ID:''},{TWILIO_AUTH_TOKEN:'sensitive'},
 {RAZORPAY_TEST_KEY_SECRET:'sensitive'},{EMAIL_FROM:'sender'}]){
   const errors=deploymentErrors({...env,...change})
   assert.ok(errors.length)
   assert.ok(!errors.join().includes('sensitive'))
 }
})
test('production MongoDB topology',()=>{
 assert.equal(transactionsAvailable({}),false)
 assert.equal(transactionsAvailable({setName:'rs0'}),true)
 assert.equal(transactionsAvailable({msg:'isdbgrid'}),true)
})
