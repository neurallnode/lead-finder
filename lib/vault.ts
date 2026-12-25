import { Entry } from '@napi-rs/keyring'
import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto'
const service='LeadFinder.local.v1'
const entry=(ref:string)=>new Entry(service,ref)
export function getSecret(ref:string):string|null{return entry(ref).getPassword()}
export function setSecret(ref:string,value:string){entry(ref).setPassword(value)}
export function removeSecret(ref:string){entry(ref).deleteCredential()}
export function secretOnce(ref:string){
 const old=getSecret(ref)
 if(old)return old
 const value=randomBytes(32).toString('hex')
 setSecret(ref,value)
 if(getSecret(ref)!==value)throw new Error('Unlock the system credential store before startup')
 return value
}
function key(){
 const k=process.env.LF_KEY
 if(!k)throw new Error('Missing encryption key')
 return Buffer.from(k,'hex')
}
export function encrypt(value:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv)
 const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')
}
export function decrypt(value:string){
 const buf=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',key(),buf.subarray(0,12))
 cipher.setAuthTag(buf.subarray(12,28))
 return Buffer.concat([cipher.update(buf.subarray(28)),cipher.final()]).toString('utf8')
}
export function digest(value:string){return createHmac('sha256',key()).update('digest:').update(value).digest('hex')}
