import {test} from 'node:test'
import assert from 'node:assert/strict'
import {apolloBatch} from '../lib/apollo-batch'
import type {Dashboard,Opportunity} from '../lib/types'

const company = (domain: string,run_id: string) =>
  ({domain,run_id,contact_status:'companies_only',contacts:[]} as unknown as Opportunity)
function workspace() {
  const campaigns = ['Software','SaaS','Other'].map((industry,i)=>({
    id:String(i),industry,description:i===2?'Other request':'Find clients',goal:'custom',
    topics:['B2B'],roles:[],markets:['IN'],languages:['en'],scheduled:true,auto_reveal:true,
    companies:Array.from({length:12},(_,j)=>'company'+i+'-'+j+'.com')
  }))
  return {
    campaigns,connections:[{id:'account',provider:'apollo',status:'active'}],
    folders:[{id:'folder',connection_id:'account'}],
    runs:campaigns.map(c=>({id:c.id,campaign_id:c.id})),
    opportunities:campaigns.flatMap(c=>c.companies.map(domain=>company(domain,c.id)))
  } as unknown as Dashboard
}
test('search both saved lists for one brief with no paid actions or schedule',()=>{
  const d = workspace()
  const input = apolloBatch(d,[...d.opportunities,...d.opportunities])!
  assert.equal(input.companies.length,24)
  assert.equal(input.daily_brand_target,24)
  assert.equal(input.folder_id,'folder')
  assert.equal(input.contact_source,'apollo')
  assert.equal(input.auto_reveal,false)
  assert.equal(input.allow_paid_search,false)
  assert.equal(input.scheduled,false)
  assert.equal(input.max_credits_per_run,0)
  assert.equal('id' in input,false)
  assert.equal(d.campaigns[0].scheduled,true)
  assert.equal(apolloBatch(d,d.opportunities,d.opportunities[24])?.companies.length,12)
})
test('exclude hidden domains, reviewed rows and unrelated or already attempted searches',()=>{
  const d = workspace()
  d.opportunities[0].needs_review = true
  d.opportunities[1].contact_status = 'search_access_needed'
  d.campaigns[1].goal = 'jobs'
  const input = apolloBatch(d,d.opportunities.slice(0,11).concat(d.opportunities.slice(12)))!
  assert.deepEqual(input.companies,d.campaigns[0].companies.slice(2,11))
  d.folders.push({...d.folders[0],id:'another'})
  assert.equal(apolloBatch(d,d.opportunities),undefined)
})
