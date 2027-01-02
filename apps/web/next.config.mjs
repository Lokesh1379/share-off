export default {
  poweredByHeader:false,
  async headers(){
    return [{source:'/:path*',headers:[
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'Content-Security-Policy',value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"}
    ]}]
  },
  async rewrites() {
    return [{source:'/api/v1/:path*',destination:(process.env.API_ORIGIN || 'http://127.0.0.1:4000')+'/api/v1/:path*'}]
  }
}
