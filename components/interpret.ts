import {useEffect,useState} from 'react'
import {fallback, type Prediction, type Corrections} from '../lib/intent'
import {request,type Session} from './session'

export function useInterpret(session:Session,text:string){
 const [last,setLast]=useState<{text:string,result:Prediction}>()
 const active=text.trim().length>=3
 useEffect(()=>{
  if(!active)return
  const abort=new AbortController()
  const timer=setTimeout(async()=>{
   const result=await request<Prediction>('interpret',session,{text},undefined,
    AbortSignal.any([abort.signal,AbortSignal.timeout(15000)])).catch(()=>fallback)
   if(!abort.signal.aborted)setLast({text,result})
  },300)
  return ()=>{clearTimeout(timer);abort.abort()}
 },[session,text,active])
 return {busy:active&&last?.text!==text,result:active&&last?.text===text?last.result:fallback}
}

export function readPreferences(key:string):Corrections|undefined{
 try{
  const data=JSON.parse(localStorage.getItem(key)??'null')
  const valid=(list:unknown)=>Array.isArray(list)&&list.length<=50&&list.every(v=>typeof v==='string'&&v.length<=120)
  if(data&&valid(data.add)&&valid(data.remove))return data
 }catch{/* Browser storage may be disabled. */}
}
export function writePreferences(key:string,changes?:Corrections){
 try{
  if(changes&&(changes.add.length||changes.remove.length))localStorage.setItem(key,JSON.stringify(changes))
  else localStorage.removeItem(key)
 }catch{/* Preferences are optional. */}
}
