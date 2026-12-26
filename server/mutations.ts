import type {CheckedKey} from './keys'
import {paidSearch} from '../lib/sources'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { DEMO, USER, WORKSPACE } from '../lib/db'
import { digest } from '../lib/vault'
import { createConnection, disconnect, refreshConnection, startRun, controlRun, readNotice, reveal, suppress } from '../lib/actions'
import { getRun } from '../lib/reads'
import { unlinkMcp } from '../lib/actions'
import { beginOAuth, spendAllowed } from './oauth'
import { createFile, revokeFiles } from './exports'
import { canonical, check, found, HttpError, json } from './http'
import { publicRun } from './queries'
import * as rules from './validation'
import { requestPhone } from '../lib/phone'

type Payload = Record<string, unknown>
type Result = { status: number, response?: unknown, location?: string }
const created = (id:string): Result => ({ status:201, response:{id} })
const accepted = (response:unknown = {}): Result => ({ status:202, response })

async function saveCampaign(db: PoolClient, body: Payload) {
  const input = rules.campaign.parse(body)
  check(DEMO || input.contact_source==='apollo',422,'apollo_required')
  let connection_id = null
  if (input.folder_id) {
    const folder = await db.query(
      `SELECT f.connection_id,c.provider FROM folders f JOIN connections c ON (c.workspace_id,c.id)=(f.workspace_id,f.connection_id)
        WHERE f.workspace_id=$1 AND f.id=$2 AND c.enabled AND c.owner_id=$3`,
      [WORKSPACE,input.folder_id,USER])
    const account=found(folder.rows[0])
    check(input.contact_source===account.provider,422,'provider_mismatch')
    if(paidSearch(account.provider)){
      check(input.allow_paid_search,422,'paid_search_confirmation_required')
      check(input.max_credits_per_run>=1,422,'run_cap')
    }
    connection_id=account.connection_id
  }
  const result = await db.query(
    `INSERT INTO campaigns(workspace_id,folder_id,connection_id,label,filters,max_per_run)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [WORKSPACE,input.folder_id,connection_id,input.name,input,input.max_credits_per_run])
  return created(result.rows[0].id)
}

async function addFolder(db: PoolClient, body: Payload) {
  const { name, connection_id } = rules.folder.parse(body)
  const result = await db.query(
    `INSERT INTO folders(workspace_id,connection_id,label)
     SELECT workspace_id,id,$3 FROM connections WHERE workspace_id=$1 AND id=$2 AND owner_id=$4 AND enabled
     AND ($5::boolean OR provider='apollo') RETURNING id`,
    [WORKSPACE,connection_id,name,USER,DEMO])
  return created(found(result.rows[0]).id)
}

async function mutate(db: PoolClient, path: string, body: Payload): Promise<Result> {
  if (path === 'campaigns') return saveCampaign(db,body)
  if (path === 'folders') return addFolder(db,body)
  if (path === 'connections/demo') {
    check(DEMO,404,'not_found')
    return created(await createConnection(db,rules.demoConnection.parse(body)))
  }
  if (path === 'profile') {
    const values = rules.profile.parse(body)
    check(!values.spendEnabled || spendAllowed(),403,'spend_disabled')
    const result = await db.query(
      `INSERT INTO settings(workspace_id,data) VALUES($1,$2)
       ON CONFLICT (workspace_id) DO UPDATE SET data=settings.data || excluded.data RETURNING data`,
      [WORKSPACE,values])
    return { status:200, response:result.rows[0].data }
  }
  if (path === 'suppressions') {
    const { kind, value } = rules.suppression.parse(body)
    await suppress(db,kind,kind === 'person' ? value : value.toLowerCase())
    await revokeFiles(db)
    return { status:204 }
  }
  if (path === 'exports') {
    const { run_id, format } = rules.file.parse(body)
    const file = await createFile(db,run_id,format)
    return { ...accepted(file), location:file.status_url }
  }

  const parts = path.split('/')
  check(parts.length === 3,404,'not_found')
  const [resource,rawId,action] = parts
  const id = rules.uuid.parse(rawId)
  if (resource === 'opportunities' && action === 'phone') {
    const input=z.object({apollo_person_id:z.string().min(1).max(2048),max_credits:z.literal(9)}).strict().parse(body)
    const run=await requestPhone(db,id,input.apollo_person_id)
    return accepted(publicRun(await getRun(db,run)))
  }
  if (path === 'opportunities/' + id + '/reveal') {
    const run = await reveal(db,id,rules.revealInput.parse(body))
    return accepted(publicRun(await getRun(db,run)))
  }
  if (resource === 'campaigns' && action === 'schedule') {
    const { enabled } = rules.schedule.parse(body)
    const result = await db.query(
      `UPDATE campaigns SET filters=jsonb_set(filters,'{scheduled}',to_jsonb($3::boolean))
        WHERE workspace_id=$1 AND id=$2`, [WORKSPACE,id,enabled])
    check(result.rowCount,404,'not_found')
    return { status:200, response:{id} }
  }
  z.object({}).strict().parse(body)
  if (resource === 'campaigns' && action === 'runs') {
    return accepted(publicRun(await getRun(db,await startRun(db,id))))
  }
  if (resource === 'runs' && (action === 'cancel' || action === 'pause' || action === 'resume')) {
    await controlRun(db,id,action)
    return accepted(publicRun(await getRun(db,id)))
  }
  if (resource === 'connections' && action === 'refresh') {
    await refreshConnection(db,id)
    return accepted()
  }
  if (resource === 'connections' && action === 'mcp-disconnect') {
    check(!DEMO,404,'not_found')
    await unlinkMcp(db,id)
    return {status:204}
  }
  if (resource === 'connections' && action === 'disconnect') {
    await disconnect(db,id)
    await revokeFiles(db)
    return accepted()
  }
  if (resource === 'notifications' && action === 'read') {
    await readNotice(db,id)
    return accepted()
  }
  throw new HttpError(404,'not_found')
}

// Serialize only competing requests for this actor, resource and key. Commit
// the replay record with the effects so retries cannot enqueue duplicate jobs.
export async function mutation(db: PoolClient, path: string, body: Payload, token: string, key: string, origin: string,grant?:CheckedKey) {
  const identity = [WORKSPACE,USER,'POST /v1/' + path,key]
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,5))',[WORKSPACE])
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [JSON.stringify(identity)])
  const fingerprint = digest('idempotency:' + canonical(body))
  const replay = (await db.query<Result & { fingerprint:string }>(
    'SELECT fingerprint,status,response,location FROM idempotency WHERE workspace_id=$1 AND user_id=$2 AND path=$3 AND key=$4',
    identity)).rows[0]
  check(!replay || fingerprint === replay.fingerprint,409,'idempotency_conflict')

  const auth = path === 'connections/apollo/start'
  if(grant?.ungrouped&&!replay){
    const other=await db.query('SELECT 1 FROM connections WHERE provider=$1 AND enabled AND apollo_user_id<>$2',[grant.provider,grant.user])
    check(!other.rowCount,409,'disconnect_existing_provider_before_replacing_key')
  }
  const result: Result = replay || (grant ? created(await createConnection(db,grant)) : auth ? { status:200 } : await mutate(db,path,body))
  if (!replay) {
    await db.query(
      `INSERT INTO idempotency(workspace_id,user_id,path,key,fingerprint,status,response,location)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[...identity,fingerprint,result.status,result.response,result.location])
  }
  if (auth) result.response = await beginOAuth(db,token,key,!!replay,origin)
  return json(result.response,result.status,result.location ? { Location:result.location } : {})
}
