import {createHash} from 'node:crypto'
import {ProviderError, requestJson, text} from './http'

const host='https://mcp.apollo.io'
const resource=host+'/mcp'
const scope='mcp_scope mixed_people_api_search'
export type McpClient={id:string,redirect:string}

export async function registerMcp(redirect:string):Promise<McpClient>{
  const data=await requestJson(host+'/api/v1/oauth/applications/register_oauth_client',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({client_name:'Lead Finder Local',redirect_uris:[redirect],
      token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],
      response_types:['code'],scope})
  })
  const id=text(data.client_id)
  if(!id || id.length>512)throw new ProviderError('mcp_setup_failed')
  return {id,redirect}
}

export function authorizeMcp(client:McpClient,state:string,verifier:string){
  const q=new URLSearchParams({client_id:client.id,redirect_uri:client.redirect,response_type:'code',
    scope,state,resource,code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url')})
  return host+'/mcp/oauth_metadata/redirect_to_authorize?'+q
}

export async function exchangeMcp(client:McpClient,credentials:{code:string,code_verifier:string}|{refresh_token:string}){
  const body=new URLSearchParams({client_id:client.id,resource, ...('code' in credentials
    ? {grant_type:'authorization_code',redirect_uri:client.redirect,...credentials}
    : {grant_type:'refresh_token',...credentials})})
  const data=await requestJson(host+'/api/v1/oauth/token',{method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},body})
  const access=text(data.access_token),refresh=text(data.refresh_token)
  if(!access || /\s/.test(access))throw new ProviderError('mcp_access_denied')
  const seconds=Number(data.expires_in)
  const expires=new Date(Date.now()+1000*(Number.isFinite(seconds)&&seconds>0?Math.min(seconds,31536000):3600))
  return {access,refresh,expires}
}
