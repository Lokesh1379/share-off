import {ImageResponse} from 'next/og'
export function GET(req:Request){
 const size=new URL(req.url).searchParams.get('size')==='512'?512:192
 return new ImageResponse(<div style={{display:'flex',width:'100%',height:'100%',alignItems:'center',justifyContent:'center',background:'#103c31'}}>
 <svg width={size*.71} height={size*.71} viewBox="0 0 100 100"><path d="M6 21H94V39A11 11 0 0 0 94 61V79H6V61A11 11 0 0 0 6 39Z" fill="#c3fb7a"/>
 <path d="M66 21V79" stroke="#103c31" strokeWidth="5" strokeDasharray="8 5"/>
 <path d="M28 63L51 37" stroke="#103c31" strokeWidth="6"/><circle cx="30" cy="39" r="5" fill="#103c31"/><circle cx="49" cy="61" r="5" fill="#103c31"/></svg></div>,{width:size,height:size})
}
