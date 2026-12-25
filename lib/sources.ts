import type {Connection, Provider} from './types'

export const providers=['apollo','prospeo','getprospect','hunter','snov'] as const
export const providerNames:Record<Provider,string>={
 apollo:'Apollo',prospeo:'Prospeo',getprospect:'GetProspect',hunter:'Hunter',snov:'Snov.io'
}
export const paidSearch=(source:Provider)=>source==='hunter'||source==='prospeo'||source==='snov'

// Group users by the actual wallet, not the masked suffix displayed in the UI.
// A pair of seats with ten credits each can spend at most their team's balance.
export function creditSummary(connections:Connection[]){
 const rows=providers.flatMap(provider=>{
  const active=connections.filter(c=>c.provider===provider && c.status!=='disabled')
  if(!active.length)return []
  const pools=new Map<string,{limit:number,credits:number}>()
  let unknown=0
  for(const c of active){
   if(c.available===null||c.pool_available===null||!['active','waiting_credit'].includes(c.status)){
    unknown++
    continue
   }
   const pool=pools.get(c.pool_id)??{limit:c.pool_available,credits:0}
   pool.credits+=c.available
   pool.limit=Math.min(pool.limit,c.pool_available)
   pools.set(c.pool_id,pool)
  }
  const available=pools.size?[...pools.values()].reduce((sum,p)=>sum+Math.min(p.limit,p.credits),0):null
  return [{provider,available,unknown}]
 })
 return {rows,total:rows.reduce((sum,r)=>sum+(r.available??0),0),unknown:rows.reduce((sum,r)=>sum+r.unknown,0)}
}
