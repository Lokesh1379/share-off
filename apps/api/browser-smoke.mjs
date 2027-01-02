import mongoose from 'mongoose'
import {hash} from 'argon2'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const uri='mongodb://127.0.0.1:27017/shareoff_browser_test'
assert.equal(process.env.MONGODB_URI,uri)
const base='http://127.0.0.1:3000'
await mongoose.connect(uri)
const db=mongoose.connection.db
const password=randomUUID()
const email=randomUUID()+'@example.org'
const browser=await chromium.launch({channel:'chrome'})
try{
 await db.collection('users').insertOne({_id:randomUUID(),name:'Tester',email,password:await hash(password),verified:true,version:0,role:'user'})
 await db.collection('deals').insertOne({_id:randomUUID(),title:'Fixture offer',brand:'Fixture',category:'Food',status:'published',expiry:'2099-12-31',url:'https://example.org/',created:new Date()})
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.setDefaultTimeout(12000)
 page.on('pageerror',err=>console.error(err.message))
 page.on('response',res=>{if(res.status()>=400)console.log(res.status(),new URL(res.url()).pathname)})
 await page.goto(base+'/account')
 await page.waitForResponse(res=>res.url().endsWith('/providers'),{timeout:2000}).catch(()=>{})
 await page.locator('[name=email]').fill(email)
 await page.locator('[name=password]').fill(password)
 await page.getByRole('button',{name:'Sign in',exact:true}).click()
 await page.getByText('Open my wallet',{exact:false}).click()
 await page.getByRole('button',{name:/Add coupon/}).click()
 for(const [name,value] of Object.entries({title:'Browser coupon',brand:'Sample',category:'Food',code:'TESTONLY',value:'10',start:'2025-01-01',expiry:'2099-01-01'}))
   await page.locator('[name='+name+']').fill(value)
 await page.getByRole('button',{name:'Save coupon'}).click()
 await page.getByText('Browser coupon',{exact:true}).waitFor()
 await page.reload()
 await page.getByText('TESTONLY',{exact:true}).waitFor()
 await page.goto(base+'/deals')
 await page.getByText('Fixture offer',{exact:true}).waitFor()
 await page.goto(base+'/console')
 await page.getByText('Apply for merchant access').waitFor()
 assert.equal(await page.getByText('Admin dashboard').count(),0)
 const admin=await browser.newPage({viewport:{width:1440,height:900}})
 const adminEmail=randomUUID()+'@example.org'
 await db.collection('users').insertOne({_id:randomUUID(),name:'Reviewer',email:adminEmail,password:await hash(password),verified:true,version:0,role:'admin'})
 const response=await admin.goto(base+'/account')
 assert.equal(response.headers()['x-content-type-options'],'nosniff')
 await admin.locator('[name=email]').fill(adminEmail)
 await admin.locator('[name=password]').fill(password)
 await admin.getByRole('button',{name:'Sign in',exact:true}).click()
 await admin.getByText('Open my wallet',{exact:false}).waitFor()
 await admin.goto(base+'/console')
 await admin.getByRole('heading',{name:'Admin dashboard'}).waitFor()
 await admin.goto(base+'/wallet')
 await admin.getByText('Your wallet is empty.',{exact:false}).waitFor()
 assert.equal(await admin.getByText('TESTONLY',{exact:true}).count(),0)
 await page.goto(base+'/account')
 await page.getByRole('button',{name:'Sign out',exact:true}).click()
 await page.getByRole('button',{name:'Sign in',exact:true}).waitFor()
 const denied=await page.request.get(base+'/api/v1/coupons')
 assert.equal(denied.status(),401)
 console.log('Desktop admin access, wallet isolation and sign-out passed')
 console.log('Mobile viewport login, wallet persistence, deal discovery and merchant access passed')
}finally{
 await browser.close()
 await mongoose.disconnect()
}
