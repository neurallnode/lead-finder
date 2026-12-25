export default {
  agentRules:false,
  experimental:{agentUpgrade:false},
  devIndicators:false,
  poweredByHeader:false,
  serverExternalPackages:['onnxruntime-node','@huggingface/tokenizers','pg','@napi-rs/keyring','exceljs','undici','cheerio'],
  async redirects(){ return [{source:'/settings/integrations',destination:'/?page=connections',permanent:false}] },
  async headers(){ return [{source:'/:path*',headers:[
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'no-referrer'},
    {key:'Content-Security-Policy',value:"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://localhost:* ws://127.0.0.1:*"}
  ]}] }
}
