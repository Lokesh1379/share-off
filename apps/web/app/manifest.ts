import type {MetadataRoute} from 'next'
export default function manifest():MetadataRoute.Manifest{
 return {name:'ShareOff Coupon Wallet',short_name:'ShareOff',start_url:'/',scope:'/',display:'standalone',
 background_color:'#f7f6ee',theme_color:'#103c31',icons:[192,512].map(size=>({
 src:'/app-icon?size='+size,sizes:size+'x'+size,type:'image/png'
 }))}
}
