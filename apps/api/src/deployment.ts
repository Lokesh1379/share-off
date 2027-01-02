export function deploymentErrors(env:NodeJS.ProcessEnv){
  const errors:string[]=[]
  const {APP_ORIGIN,AUTH_SECRET,WALLET_KEY,MONGODB_URI,PORT}=env
  try{
    const url=new URL(APP_ORIGIN||'')
    if(url.protocol!=='https:'||url.origin!==APP_ORIGIN)throw Error()
  }catch{errors.push('APP_ORIGIN must be an HTTPS origin without a trailing slash')}
  if(!/^mongodb(\+srv)?:\/\//.test(MONGODB_URI||''))errors.push('MONGODB_URI is missing or invalid')
  if(!AUTH_SECRET||AUTH_SECRET.trim().length<32)errors.push('AUTH_SECRET needs at least 32 characters')
  if(!/^[a-f0-9]{64}$/i.test(WALLET_KEY||'')||WALLET_KEY===AUTH_SECRET)errors.push('WALLET_KEY needs a separate 32-byte hex key')
  if(PORT!==undefined&&(!/^\d+$/.test(PORT)||Number(PORT)<1||Number(PORT)>65535))errors.push('Invalid PORT')
  const mail=!!env.RESEND_API_KEY&&!!env.EMAIL_FROM
  const sms=[env.TWILIO_ACCOUNT_SID,env.TWILIO_AUTH_TOKEN,env.TWILIO_VERIFY_SID]
  if(Boolean(env.RESEND_API_KEY)!==Boolean(env.EMAIL_FROM))errors.push('Incomplete email configuration')
  if(sms.some(Boolean)&&!sms.every(Boolean))errors.push('Incomplete SMS configuration')
  if(!mail&&!sms.every(Boolean)&&!env.GOOGLE_CLIENT_ID)errors.push('Configure a registration provider')
  if(env.RAZORPAY_TEST_KEY_ID||env.RAZORPAY_TEST_KEY_SECRET)errors.push('Remove sandbox credentials from production')
  return errors
}
export function transactionsAvailable(info:{setName?:string,msg?:string}){
  return Boolean(info.setName||info.msg==='isdbgrid')
}
