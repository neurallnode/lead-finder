import type {PoolClient} from 'pg'
import type {Dashboard, Opportunity, Run, Contact} from './types'
import {DEMO,USER} from './db'
import {decrypt,digest} from './vault'

export function required<T>(value:T|undefined):T{
 if(value===undefined) throw Error('not_found')
 return value
}
const runsQuery=`SELECT r.id,campaign_id,r.status,r.progress,r.blocker,r.next_check_at,r.created_at,
 coalesce(sum(a.charged),0)::int credits_spent,
 coalesce(sum(a.held) filter(where a.state in ('reserved','sent','uncertain')),0)::int credits_held
 FROM runs r LEFT JOIN jobs j ON j.run_id=r.id LEFT JOIN attempts a ON a.job_id=j.id
 WHERE ($1::uuid IS NULL OR r.id=$1) GROUP BY r.workspace_id,r.id ORDER BY r.created_at DESC`
export async function getRun(db:PoolClient,id:string):Promise<Run>{
 return required((await db.query(runsQuery,[id])).rows[0])
}
export async function opportunities(db:PoolClient,runId?:string):Promise<Opportunity[]>{
 const result=await db.query(`SELECT o.id,o.run_id,o.lead,o.status,r.connection_id,g.enabled,
 g.provider='apollo' AND o.status='needs_connection' AND EXISTS (
   SELECT FROM jobs j WHERE j.opportunity_id=o.id AND j.stage='search' AND j.state='needs_connection'
   AND j.reason IN ('apollo_search_denied','forbidden','mcp_access_denied')
 ) AS search_denied,c.source,c.apollo_person_id,c.person_name,
 c.job_title,c.status candidate_status,c.email_status,c.email_observed_at,c.email_ciphertext,c.grant_id,p.rank,
 p.search_name,p.search_title,p.checked_at,ph.state phone_state,ph.payload->>'phoneCipher' phone_cipher
 FROM opportunities o JOIN runs r ON r.id=o.run_id
 LEFT JOIN connections g ON g.id=r.connection_id AND g.owner_id=r.created_by AND ($3::boolean OR g.provider='apollo')
 LEFT JOIN candidates p ON p.opportunity_id=o.id AND g.enabled
 LEFT JOIN contacts c ON c.apollo_person_id=p.apollo_person_id AND c.brand_id=o.brand_id AND c.source=g.provider
 AND c.status<>'suppressed' AND NOT EXISTS(SELECT FROM suppressions s WHERE
   (s.kind='person' AND s.value_key=p.apollo_person_id) OR (s.kind='email' AND s.value_key=c.email_hash))
 LEFT JOIN LATERAL (
   SELECT state,payload FROM jobs WHERE connection_id=g.id AND apollo_person_id=c.apollo_person_id
    AND brand_id=o.brand_id AND payload->>'kind'='phone' AND state<>'cancelled'
    ORDER BY created_at DESC LIMIT 1
 ) ph ON c.source='apollo'
 WHERE ($1::uuid IS NULL OR o.run_id=$1) AND r.created_by=$2 AND o.status<>'suppressed'
 AND NOT EXISTS(SELECT FROM suppressions s WHERE s.kind='domain' AND s.value_key=o.lead->>'domain')
 ORDER BY r.created_at DESC,(o.lead->>'score')::int DESC,o.id,p.rank DESC`,[runId??null,USER,DEMO])
 const out=new Map<string,Opportunity>()
 for(const row of result.rows){
  const status=!row.connection_id?'companies_only':!row.enabled?'needs_connection':row.search_denied?'search_access_needed':row.status
  const op:Opportunity=out.get(row.id)??{...row.lead,id:row.id,run_id:row.run_id,contacts:[],contact_status:status}
  // Historical records can contain public site text. Never expose it as a contact source.
  if(!DEMO){
   op.business_summary=null
   if('publicContact' in op)delete op.publicContact
  }
  out.set(row.id,op)
  if(!row.apollo_person_id)continue
  const visible=row.connection_id===row.grant_id&&row.email_status==='verified'&&row.email_ciphertext
  const contact:Contact={source:row.source,apollo_person_id:row.apollo_person_id,name:visible?row.person_name:row.search_name,
   job_title:visible?row.job_title:row.search_title,rank:row.rank,status:visible?'verified_work':row.candidate_status==='verified_work'?'already_revealed':row.candidate_status,
   email_status:visible?'verified':null,observed_at:visible?row.email_observed_at:row.checked_at,
   work_email:visible?decrypt(row.email_ciphertext.toString()):null}
  if(row.phone_state){
   contact.phone=row.phone_cipher?decrypt(row.phone_cipher):null
   contact.phone_status=row.phone_state==='done'?(contact.phone?'available':'no_match'):
    ['leased','ready','dispatched'].includes(row.phone_state)?'pending':row.phone_state
  }
  op.contacts.push(contact)
  if(visible)op.contact_status='verified_work'
 }
 for(const o of out.values()){
  if(!o.contacts.length&&o.contact_status==='ready')o.contact_status='no_match'
  o.contacts.sort((a,b)=>Number(!!b.work_email)-Number(!!a.work_email))
 }
 return [...out.values()]
}
export async function dashboard(db:PoolClient):Promise<Omit<Dashboard,'exports'>>{
 const connections=(await db.query(`SELECT c.id,c.label,c.provider,c.team_id,
 c.enabled AND c.mcp_ref IS NOT NULL AS mcp_connected,
 CASE WHEN c.enabled AND c.status IN ('active','waiting_credit') AND c.valid_until>now() AND t.valid_until>now() THEN t.available END pool_available,
 CASE WHEN NOT c.enabled THEN 'disabled' WHEN c.status='active' AND least(c.available,t.available)=0 THEN 'waiting_credit' ELSE c.status END status,
 CASE WHEN c.enabled AND c.status IN ('active','waiting_credit') AND c.valid_until>now() AND t.valid_until>now() THEN least(c.available,t.available) END available,
 c.checked_at,'Local owner' AS owner_label,'••••'||right(c.team_id,4) team_hint,c.next_check_at,c.cycle_end
 FROM connections c JOIN teams t USING(workspace_id,team_id) WHERE owner_id=$1 ORDER BY c.label`,[USER])).rows.map(({team_id,...row})=>({...row,pool_id:digest(team_id)}))
 const folders=(await db.query('SELECT id,label AS name,connection_id FROM folders ORDER BY label')).rows
 const campaigns=(await db.query('SELECT id,filters FROM campaigns ORDER BY created_at DESC')).rows.map(r=>({...r.filters,id:r.id}))
 const runs=(await db.query(runsQuery,[null])).rows
 const notifications=(await db.query(`SELECT n.id,event,pending,created_at,nr.notice_id IS NOT NULL AS read FROM notices n
 LEFT JOIN notice_reads nr ON nr.notice_id=n.id AND nr.user_id=$1 ORDER BY created_at DESC LIMIT 100`,[USER])).rows
 const settings=(await db.query('SELECT data FROM settings')).rows[0]?.data??{}
 const usage=(await db.query(`SELECT
 (SELECT count(*) FROM search_tasks)::int "searchQueries",
 (SELECT coalesce(sum(cost),0)::float FROM search_tasks) "searchCost",
 (SELECT count(*) FROM audit WHERE action='duplicate')::int "duplicateLookups",
 (SELECT count(*) FROM jobs WHERE state='failed')::int failures,
 (SELECT count(*) FROM suppressions)::int suppressed,
 (SELECT count(*) FROM attempts WHERE state='uncertain')::int unresolved,
 (SELECT coalesce(floor(extract(epoch FROM now()-min(created_at))/60),0)::int FROM jobs
 WHERE state NOT IN ('done','failed','cancelled')) "oldestPendingMinutes"`)).rows[0]
 return {connections,folders,campaigns,runs,notifications,settings:{...settings,...usage},opportunities:await opportunities(db)}
}
