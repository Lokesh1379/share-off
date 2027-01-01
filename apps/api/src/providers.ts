import { OAuth2Client } from 'google-auth-library'

export function providers() {
  const e = process.env
  const origin = e.APP_ORIGIN || 'http://localhost:3000'
  const secret = e.AUTH_SECRET || ''
  const google = new OAuth2Client(e.GOOGLE_CLIENT_ID)
  async function verify(path: string, data: Record<string,string>) {
    const credentials = Buffer.from(e.TWILIO_ACCOUNT_SID + ':' + e.TWILIO_AUTH_TOKEN).toString('base64')
    const result = await fetch('https://verify.twilio.com/v2/Services/' + e.TWILIO_VERIFY_SID + '/' + path, {
      method:'POST', headers:{Authorization:'Basic ' + credentials},
      body:new URLSearchParams(data), signal:AbortSignal.timeout(8000)
    })
    if (!result.ok) return false
    return path === 'Verifications' || (await result.json()).status === 'approved'
  }
  return {
    origin, secret,
    googleId:e.GOOGLE_CLIENT_ID,
    google: e.GOOGLE_CLIENT_ID ? async (idToken:string) => {
      const ticket = await google.verifyIdToken({idToken,audience:e.GOOGLE_CLIENT_ID})
      const payload = ticket.getPayload()
      if (!payload?.email_verified || !payload.email) throw Error()
      return {sub:payload.sub,email:payload.email.toLowerCase(),name:payload.name || 'Member'}
    } : undefined,
    sms:e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN && e.TWILIO_VERIFY_SID ?
      (To:string, Code?:string) => Code ? verify('VerificationCheck',{To,Code}) : verify('Verifications',{To,Channel:'sms'}) : undefined,
    mail:e.RESEND_API_KEY && e.EMAIL_FROM ? async (to:string, action:string, token:string) => {
      const url = origin + '/account#' + action + '=' + token
      const response = await fetch('https://api.resend.com/emails',{
        method:'POST',headers:{Authorization:'Bearer ' + e.RESEND_API_KEY,'Content-Type':'application/json'},
        body:JSON.stringify({from:e.EMAIL_FROM,to:[to],subject:action==='verify'?'Verify your ShareOff email':'Reset your ShareOff password',
          text:'Open this link within 20 minutes: ' + url}),signal:AbortSignal.timeout(8000)
      })
      if (!response.ok) throw Error()
    } : undefined
  }
}
