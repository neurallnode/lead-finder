import {z} from 'zod'
import {DEMO} from '../lib/db'
import {readBalance} from '../providers/registry'
import {ProviderError} from '../providers/http'
import {check,HttpError} from './http'

const label=z.string().trim().min(1).max(120)
const secret=z.string().trim().min(1).max(1000).regex(/^[!-~]+$/)
const schema=z.discriminatedUnion('provider',[
 z.object({provider:z.enum(['apollo','hunter','getprospect','prospeo']),label,apiKey:secret}).strict(),
 z.object({provider:z.literal('snov'),label,clientId:secret,clientSecret:secret}).strict()
])
export type CheckedKey=Awaited<ReturnType<typeof verifyKey>>
export async function verifyKey(body:unknown){
 check(!DEMO,403,'live_mode_required')
 const input=schema.parse(body)
 const key=input.provider==='snov'?JSON.stringify({clientId:input.clientId,clientSecret:input.clientSecret}):input.apiKey
 check(!input.label.includes(input.provider==='snov'?input.clientSecret:key),422,'use_a_private_account_label')
 try{
  const info=await readBalance(input.provider,key)
  const credits=info.userCredits===null||info.teamCredits===null?null:Math.min(info.userCredits,info.teamCredits)
  return {key,label:input.label,provider:input.provider,team:info.team,user:info.user,credits:credits??0,
   unknown:credits===null,ungrouped:'ungrouped' in info&&!!info.ungrouped}
 }catch(error){
  const code=error instanceof ProviderError?error.code:'provider_unavailable'
  if(code==='rate_limit')throw new HttpError(429,'rate_limit')
  if(['needs_connection','forbidden','invalid_config'].includes(code))throw new HttpError(422,'check_credentials_and_api_permissions')
  throw new HttpError(502,'provider_balance_check_failed')
 }
}
