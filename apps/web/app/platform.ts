export async function platform(path:string,body?:object){
 const send=()=>fetch('/api/v1/auth/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 let res=await send()
 if(res.status===401){
   if(!(await fetch('/api/v1/auth/refresh',{method:'POST'})).ok){location.assign('/account');throw Error('Sign in required')}
   res=await send()
 }
 const data=await res.json()
 if(!res.ok)throw Error(data.error||'Please try again.')
 return data
}
