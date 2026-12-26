import {randomUUID} from 'node:crypto'
import {tx,DEMO} from '../lib/db'
import {getSecret} from '../lib/vault'
import {notice,publish,retireGrant,stageGrant,restoreCandidates} from '../lib/actions'
import {readBalance} from '../providers/registry'
import {apolloToken,ProviderError} from '../providers'
import {exchangeMcp} from '../providers/mcp-auth'

// MCP authorizes profile search only. Its tokens never replace the account
// credential used by balance reports or individually approved enrichments.
export async function mcpCredential(id:string){
 const grant=await tx(async db=>{
  const g=(await db.query(`SELECT mcp_ref,mcp_expires_at,mcp_client,mcp_refresh_started FROM connections
    WHERE id=$1 AND provider='apollo' AND enabled FOR UPDATE`,[id])).rows[0]
  if(!g?.mcp_ref||!g.mcp_client)throw new ProviderError('mcp_access_denied')
  const expires=g.mcp_expires_at?.getTime()
  if(!expires)throw new ProviderError('mcp_access_denied')
  if(expires>Date.now()+60000){
   const token=getSecret(g.mcp_ref)
   if(!token)throw new ProviderError('mcp_access_denied')
   return {token,ref:g.mcp_ref as string}
  }
  if(g.mcp_refresh_started)throw new ProviderError(g.mcp_refresh_started.getTime()+30000>Date.now()?'refresh_in_progress':'mcp_access_denied',5)
  const refresh=getSecret(g.mcp_ref+'-refresh')
  if(!refresh)throw new ProviderError('mcp_access_denied')
  // Claim the rotating refresh token once, including across worker crashes.
  await db.query('UPDATE connections SET mcp_refresh_started=now() WHERE id=$1',[id])
  return {client:g.mcp_client,refresh,ref:g.mcp_ref as string}
 })
 if(grant.token)return {token:grant.token,ref:grant.ref}
 if(!grant.refresh)throw new ProviderError('mcp_access_denied')
 const pair=await exchangeMcp(grant.client,{refresh_token:grant.refresh}).catch(()=>{throw new ProviderError('mcp_access_denied')})
 const ref=randomUUID()
 await tx(async db=>{
  const saved=await db.query(`UPDATE connections SET mcp_ref=$1,mcp_expires_at=$2,mcp_refresh_started=NULL
    WHERE id=$3 AND enabled AND mcp_ref=$4`,[ref,pair.expires,id,grant.ref])
  if(!saved.rowCount)throw new ProviderError('mcp_access_denied')
  stageGrant(db,ref,pair.access,pair.refresh||grant.refresh)
  retireGrant(db,grant.ref)
 })
 return {token:pair.access,ref}
}

export async function credential(id:string,force=false):Promise<string|null>{
 const g=await tx(async db=>(await db.query('SELECT * FROM connections WHERE id=$1 AND enabled',[id])).rows[0])
 if(!g)throw new ProviderError('needs_connection')
 if(DEMO)return null
 const key=getSecret(g.secret_ref)
 if(!key)throw new ProviderError('needs_connection')
 if(g.provider!=='apollo'||!key.startsWith('Bearer '))return key
 if(!g.expires_at){
  if(g.status==='unknown'&&g.valid_until?.getTime()>Date.now()-30000)throw new ProviderError('refresh_in_progress',5)
  throw new ProviderError('needs_connection')
 }
 if(!force&&g.expires_at.getTime()>Date.now()+90000)return key
 const token=getSecret(g.secret_ref+'-refresh')
 const clientId=getSecret('apollo-client-id'),clientSecret=getSecret('apollo-client-secret'),redirectUri=process.env.LF_OAUTH_REDIRECT
 if(!token||!clientId||!clientSecret||!redirectUri)throw new ProviderError('needs_connection')
 // Invalidate the consumed refresh version before making the one-time exchange.
 const lock=await tx(async db=>(await db.query(`UPDATE connections SET version=version+1,status='unknown',
 expires_at=NULL,valid_until=now(),next_check_at=now()+interval '30 seconds'
 WHERE id=$1 AND version=$2 AND enabled AND expires_at IS NOT NULL RETURNING version`,[id,g.version])).rows[0])
 if(!lock)throw new ProviderError('refresh_in_progress',5)
 let pair:Awaited<ReturnType<typeof apolloToken>>
 try{
  pair=await apolloToken({clientId,clientSecret,redirectUri},{refresh_token:token})
 }catch{
  // A possibly consumed refresh token cannot be used a second time.
  await tx(async db=>{
   const reset=await db.query(`UPDATE connections SET status='needs_connection',next_check_at=NULL
    WHERE id=$1 AND version=$2 AND enabled`,[id,lock.version])
   if(reset.rowCount)retireGrant(db,g.secret_ref)
  })
  throw new ProviderError('needs_connection')
 }
 const next='Bearer '+pair.access_token,ref=randomUUID()
 await tx(async db=>{
  const saved=await db.query(`UPDATE connections SET secret_ref=$1,status='active',expires_at=$2,
    version=version+1,next_check_at=now() WHERE id=$3 AND version=$4 AND enabled`,
    [ref,new Date(Date.now()+1000*pair.expires_in),id,lock.version])
  if(!saved.rowCount)throw new ProviderError('needs_connection')
  stageGrant(db,ref,next,pair.refresh_token)
  retireGrant(db,g.secret_ref)
 })
 return next
}

// Holds are already reflected in local balances. Subtract them once from the
// provider snapshot, never a second time from the local counter.
export function reconciled(reported:number,local:number,held:number,renewed:boolean,used:number,initial=false){
 const fresh=Math.max(0,reported-held)
 return renewed||(used===0&&(initial||local===0)&&held===0)?fresh:Math.min(fresh,local)
}

export async function syncBalance(id:string,manual=false){
 const key=await credential(id)
 const g=await tx(async db=>(await db.query(`SELECT c.*,t.revision FROM connections c JOIN teams t USING(team_id,workspace_id)
  WHERE c.id=$1 AND enabled`,[id])).rows[0])
 if(!g)throw new ProviderError('needs_connection')
 const info=key?await readBalance(g.provider,key):{team:g.team_id,user:g.apollo_user_id,teamCredits:g.initial_credits,userCredits:g.initial_credits,cycleEnd:null}
 if(info.team!==g.team_id||info.user!==g.apollo_user_id)throw new ProviderError('needs_connection')
 await tx(async db=>{
  const t=(await db.query('SELECT * FROM teams WHERE team_id=$1 FOR UPDATE',[info.team])).rows[0]
  const current=(await db.query('SELECT * FROM connections WHERE id=$1 AND enabled FOR UPDATE',[id])).rows[0]
  if(!current||t.revision!==g.revision||current.version!==g.version)return
  const now=Date.now()
  const next=info.cycleEnd?Date.parse(info.cycleEnd):null
  // Keep the ledger and former cycle intact while the snapshot is incomplete.
  // A missing user balance need not stop a different authorized user.
  if(info.teamCredits===null||info.userCredits===null||(next!==null&&next<=now)||
    (next===null&&t.cycle_end?.getTime()<=now)){
   // A denied balance report invalidates this seat, not every teammate.
   if((next??Infinity)<=now)
    await db.query('UPDATE teams SET valid_until=now(),revision=revision+1 WHERE team_id=$1',[info.team])
   await db.query(`UPDATE connections SET status='unknown',checked_at=now(),valid_until=now(),
      next_check_at=now()+interval '5 minutes' WHERE id=$1`,[id])
   return
  }
  const rollover=(end:Date|null)=>DEMO?manual:!!(end&&end.getTime()<=now&&next!==null&&next>now)
  const teamRenewal=rollover(t.cycle_end)
  const userRenewal=rollover(current.cycle_end)
  const holds=(await db.query(`SELECT
   coalesce(sum(a.held) FILTER(WHERE a.state IN ('reserved','sent','uncertain')),0)::int team_held,
   coalesce(sum(a.held) FILTER(WHERE c.id=$2 AND a.state IN ('reserved','sent','uncertain')),0)::int user_held,
   coalesce(sum(a.charged) FILTER(WHERE c.id=$2 AND a.state='settled' AND (a.cycle_end IS NULL OR a.cycle_end=$3::timestamptz)),0)::int user_used
   FROM attempts a JOIN jobs j ON a.job_id=j.id JOIN connections c ON j.connection_id=c.id WHERE c.team_id=$1`,
   [info.team,id,current.cycle_end])).rows[0]
  const team=reconciled(info.teamCredits,t.available,holds.team_held,teamRenewal,t.used,t.revision===0)
  const user=reconciled(info.userCredits,current.available,holds.user_held,userRenewal,holds.user_used,t.revision===0)
  const available=team>0&&user>0&&(teamRenewal||t.period_cap===null||t.used<t.period_cap)
  const boundary=info.cycleEnd??t.cycle_end
  const until=new Date(Math.min(now+300000,boundary?new Date(boundary).getTime():Infinity))
  await db.query(`UPDATE teams SET available=$2,valid_until=$3,revision=revision+1,cycle_end=$4,used=CASE WHEN $5 THEN 0 ELSE used END
   WHERE team_id=$1`,[info.team,team,DEMO?'infinity':until,boundary,teamRenewal])
  await db.query(`UPDATE connections SET available=$2,checked_at=now(),cycle_end=$3,status=$4,next_check_at=$5,valid_until=$6 WHERE id=$1`,
   [id,user,boundary,available?'active':'waiting_credit',DEMO?null:available?
    new Date(now+240000):new Date(Math.max(now+300000,next?next+30000:now+3600000)),DEMO?'infinity':until])
  const jobs=await db.query(`UPDATE jobs SET state='ready',reason=NULL,next_at=now() WHERE connection_id=$1 AND
    NOT (stage='search' AND coalesce(reason,'') IN ('forbidden','apollo_search_denied','mcp_access_denied')) AND
    ((stage='search' AND (state='needs_connection' OR ($2 AND state='waiting_credit' AND reason IS DISTINCT FROM 'run_cap'))) OR
    ($2 AND stage='enrich' AND (state='needs_connection' OR (state='waiting_credit' AND reason IS DISTINCT FROM 'run_cap'))))
    RETURNING run_id,apollo_person_id`,[id,available])
  await restoreCandidates(db,jobs.rows)
  for(const run of new Set(jobs.rows.map(j=>j.run_id)))await publish(db,run)
  if(available)await db.query("UPDATE notices SET active=false WHERE event IN ('all_credits_exhausted','waiting_credit','needs_connection')")
 })
}
export async function checkDue(){
 const grant=await tx(async db=>(await db.query(`UPDATE connections SET next_check_at=now()+interval '2 minutes'
 WHERE id=(SELECT id FROM connections WHERE enabled AND next_check_at<=now() ORDER BY next_check_at LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING id,version`)).rows[0])
 if(!grant)return
 try{await syncBalance(grant.id,true)}
 catch(error){
  const e=error instanceof ProviderError?error:new ProviderError('provider_unavailable')
  const reconnect=['needs_connection','forbidden'].includes(e.code)
  await tx(async db=>{
   const changed=await db.query(`UPDATE connections SET status=$2,next_check_at=$3,valid_until=now() WHERE id=$1 AND enabled AND version=$4`,
    [grant.id,reconnect?'needs_connection':'unknown',reconnect?null:new Date(Date.now()+1000*(e.retryAfter??300)),grant.version])
   if(changed.rowCount)await notice(db,e.code)
  })
 }
}
