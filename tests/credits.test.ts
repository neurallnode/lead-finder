import test from 'node:test'
import assert from 'node:assert/strict'
import {creditSummary} from '../lib/sources'
import type {Connection,Campaign,DiscoveryContext} from '../lib/types'
import {discover} from '../providers'

test('combined credits count seats only up to a shared pool and isolate provider accounts',()=>{
 const seat=(provider:Connection['provider'],available:number|null,pool_available=10,status='active',pool_id='A')=>
  ({provider,available,pool_available,status,pool_id} as Connection)
 const summary=creditSummary([seat('apollo',8),seat('apollo',8),seat('apollo',3,10,'active','B'),
   seat('prospeo',7),seat('snov',0,0,'waiting_credit'),seat('hunter',null),seat('getprospect',2),
   seat('hunter',3,3,'disabled'),seat('hunter',5,5,'needs_connection')])
 assert.equal(summary.total,22)
 assert.equal(summary.unknown,2)
 assert.deepEqual(summary.rows.map(r=>r.available),[13,7,2,null,0])
})

test('direct company domains work without a discovery API and lack automatic spending evidence',async()=>{
 const leads=await discover({companies:['www.hunter.io','https://hunter.io/search','prospeo.io'],
   goal:'custom',industry:'Research',daily_brand_target:10} as Campaign,{demo:false} as DiscoveryContext)
 assert.deepEqual(leads.map(l=>l.domain),['hunter.io','prospeo.io'])
 assert.ok(leads.every(l=>!l.eligible&&!l.evidence.length&&!l.score))
})
