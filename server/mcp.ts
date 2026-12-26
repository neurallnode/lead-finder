import { createHmac,randomUUID } from 'node:crypto'
import { z } from 'zod'
import { DEMO,USER,WORKSPACE,tx } from '../lib/db'
import { publish,retireGrant,stageGrant } from '../lib/actions'
import { authorizeMcp,exchangeMcp,registerMcp,type McpClient } from '../providers/mcp-auth'
import { authenticate } from './auth'
import { check,digest,HttpError,json,privateResponse } from './http'
import { uuid } from './validation'

const callback='/v1/connections/apollo/mcp/callback'
const mac=(token:string,name:string)=>createHmac('sha256',token).update('apollo-mcp:'+name).digest('base64url')
const redirect=(status:string)=>privateResponse(null,303,{Location:'/?mcp='+status+(status==='connected'?'#overview':'#connections')})

export async function beginMcp(token:string,key:string,origin:string,id:string,body:unknown){
  check(!DEMO,404,'not_found')
  check(/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(origin),403,'invalid_origin')
  uuid.parse(id)
  const {run_id:run}=z.object({run_id:uuid.optional()}).strict().parse(body)
  const uri=origin+callback
  const state=mac(token,'state:'+key)
  const verifier=mac(token,'verifier:'+state)
  const values=[WORKSPACE,digest(token),digest(state)]
  const account=await tx(async db=>{
    await authenticate(db,token)
    const c=(await db.query("SELECT secret_ref,mcp_client FROM connections WHERE id=$1 AND owner_id=$2 AND enabled AND provider='apollo'",[id,USER])).rows[0]
    check(c,404,'not_found')
    if(run)check((await db.query(`SELECT FROM runs WHERE id=$1 AND connection_id=$2 AND created_by=$3
      AND status='needs_connection' AND blocker IN ('forbidden','apollo_search_denied','mcp_access_denied')`,[run,id,USER])).rowCount,409,'conflict')
    return c
  })
  let client:McpClient
  try{client=account.mcp_client?.redirect===uri ? account.mcp_client : await registerMcp(uri)}
  catch{throw new HttpError(502,'mcp_setup_failed')}
  return tx(async db=>{
    await authenticate(db,token)
    const c=await db.query(`SELECT mcp_ref FROM connections WHERE id=$1 AND owner_id=$2 AND enabled
      AND secret_ref=$3 AND provider='apollo' FOR UPDATE`,[id,USER,account.secret_ref])
    check(c.rowCount,409,'conflict')
    const info={id,run,client,ref:account.secret_ref,previous:c.rows[0].mcp_ref}
    await db.query('DELETE FROM oauth_state WHERE workspace_id=$1 AND expires_at<=now()',[WORKSPACE])
    const pending=await db.query(`INSERT INTO oauth_state(workspace_id,session_digest,state_digest,mcp)
      VALUES($1,$2,$3,$4) ON CONFLICT(workspace_id,state_digest) DO UPDATE SET mcp=oauth_state.mcp
      RETURNING mcp`,[...values,info])
    const saved=pending.rows[0].mcp
    check(saved?.id===id && saved.run===run && saved.client.redirect===uri,409,'idempotency_conflict')
    return json({authorization_url:authorizeMcp(saved.client,state,verifier)})
  })
}

export async function completeMcp(token:string,query:URLSearchParams,host:string|null){
  check(!DEMO,404,'not_found')
  const states=query.getAll('state'),codes=query.getAll('code'),errors=query.getAll('error')
  check(states.length===1 && /^[\w-]{43}$/.test(states[0]) && codes.length+errors.length===1,400,'invalid_callback')
  const state=states[0]
  try{
    const pending=await tx(async db=>{
      await authenticate(db,token)
      const {rows}=await db.query(`DELETE FROM oauth_state WHERE workspace_id=$1 AND session_digest=$2 AND state_digest=$3
        AND expires_at>now() AND mcp IS NOT NULL RETURNING mcp`,[WORKSPACE,digest(token),digest(state)])
      const info=rows[0]?.mcp
      check(info && new URL(info.client.redirect).host===host,403,'invalid_state')
      return info
    })
    if(!codes[0])return redirect('cancelled')
    const grant=await exchangeMcp(pending.client,{code:codes[0],code_verifier:mac(token,'verifier:'+state)})
    await tx(async db=>{
      await authenticate(db,token)
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,5))',[WORKSPACE])
      const ref=randomUUID()
      const changed=await db.query(`UPDATE connections SET mcp_ref=$1,mcp_expires_at=$2,mcp_client=$3,mcp_refresh_started=NULL
        WHERE id=$4 AND owner_id=$5 AND secret_ref=$6 AND mcp_ref IS NOT DISTINCT FROM $7
        AND enabled AND provider='apollo'`,[ref,grant.expires,pending.client,pending.id,USER,pending.ref,pending.previous])
      check(changed.rowCount,409,'conflict')
      stageGrant(db,ref,grant.access,grant.refresh)
      if(pending.previous)retireGrant(db,pending.previous)
      // The optional retry is limited to denied searches on the chosen run.
      // Never resume enrichment, phone jobs, paused runs or unrelated queues.
      if(!pending.run)return
      const retry=await db.query(`WITH resumed AS (
        UPDATE jobs j SET state='ready',reason=NULL,next_at=now(),retries=0
        FROM runs r WHERE j.run_id=r.id AND r.id=$1 AND r.created_by=$2 AND r.status='needs_connection'
        AND r.connection_id=$3 AND j.connection_id=$3 AND j.stage='search' AND j.state='needs_connection'
        AND j.reason IN ('apollo_search_denied','forbidden','mcp_access_denied') RETURNING j.opportunity_id)
        UPDATE opportunities SET status='pending' WHERE id IN (SELECT opportunity_id FROM resumed)
        AND status<>'suppressed'`,[pending.run,USER,pending.id])
      if(retry.rowCount)await publish(db,pending.run)
    })
    return redirect('connected')
  }catch(e){
    return redirect(e instanceof HttpError && [401,403].includes(e.status)?'expired':'failed')
  }
}
