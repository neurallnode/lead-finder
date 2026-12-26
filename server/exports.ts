import {providers} from '../lib/sources'
import type { PoolClient } from 'pg'
import type { ExportFile, Opportunity } from '../lib/types'
import { DEMO, WORKSPACE, USER } from '../lib/db'
import { getRun, opportunities } from '../lib/reads'
import { check, found, privateResponse } from './http'

// All spreadsheet fields, including evidence and names supplied by providers,
// are text. A leading quote also neutralizes formula-like CSV values on import.
function cell(input: unknown): string {
  const text = String(input ?? '').replace(/\p{Cc}/gu, c => '\t\r\n'.includes(c) ? c : '').slice(0, 32766)
  return /^[\s\uFEFF]*[=+\-@＝＋－＠\r\n\t]/u.test(text) ? "'" + text : text
}

export function exportRows(results: Opportunity[]) {
  const header = ['brand','domain','industry','market','deal','score','business_summary','evidence',
    'contact_status','source','contact_name','job_title','work_email','email_status','checked_at','mode']
  const rows = [header]
  for (const item of results) {
    const contacts = item.contacts.filter(c => (DEMO ? providers.includes(c.source) : c.source==='apollo') && c.apollo_person_id)
    for (const person of contacts.length ? contacts : [null]) {
      rows.push([item.brand, item.domain, item.industry, item.market, item.deal, item.score,
        item.business_summary, item.evidence.map(f => [f.source, f.observed_at, f.url].join(' ')).join(' | '),
        person?.status || item.contact_status, person?.source, person?.name, person?.job_title,
        person?.email_status === 'verified' ? person.work_email : null,
        person?.email_status, person?.observed_at, DEMO ? 'synthetic' : 'live'].map(cell))
    }
  }
  return rows
}

type ExportRecord = Pick<ExportFile,'id'|'format'|'run_id'|'status'> & { expires_at: Date }

function file(record: ExportRecord): ExportFile {
  const url = '/v1/exports/' + record.id
  return {
    id: record.id, status: record.status, format: record.format, run_id: record.run_id,
    expires_at: record.expires_at.toISOString(), status_url: url,
    ...(record.status === 'ready' ? { download_url: url + '?download=true' } : {}),
  }
}

export async function listFiles(db: PoolClient, id?: string) {
  const result = await db.query<ExportRecord>(
    `SELECT id,format,run_id,expires_at,
        CASE WHEN revoked THEN 'revoked' WHEN expires_at<=now() THEN 'expired' ELSE 'ready' END AS status
       FROM exports WHERE workspace_id=$1 AND user_id=$2 AND ($3::uuid IS NULL OR id=$3)
       ORDER BY created_at DESC LIMIT 100`, [WORKSPACE,USER,id ?? null])
  return result.rows.map(file)
}

export async function createFile(db: PoolClient, run_id: string, format: ExportFile['format']) {
  await getRun(db,run_id)
  const result = await db.query(
    'INSERT INTO exports(workspace_id,user_id,run_id,format) VALUES($1,$2,$3,$4) RETURNING id',
    [WORKSPACE, USER, run_id, format])
  return found((await listFiles(db,result.rows[0].id))[0])
}

export async function revokeFiles(db: PoolClient) {
  await db.query('UPDATE exports SET revoked=true WHERE workspace_id=$1 AND expires_at>now() AND NOT revoked', [WORKSPACE])
}

export async function authorizeDownload(db: PoolClient, id: string) {
  const info = found((await listFiles(db,id))[0])
  check(info.status === 'ready', 410, 'export_' + info.status)
  await db.query('INSERT INTO export_audit(workspace_id,user_id,export_id) VALUES($1,$2,$3)', [WORKSPACE,USER,id])
  return { info, rows: exportRows(await opportunities(db,info.run_id)) }
}

export async function spreadsheet({ info, rows }: Awaited<ReturnType<typeof authorizeDownload>>) {
  const fileName = 'lead-finder-' + (DEMO ? 'demo-' : '') + info.run_id.slice(0,8) + '.' + info.format
  const disposition = 'attachment; filename="' + fileName + '"'
  if (info.format === 'csv') {
    const csv = rows.map(row => row.map(field => '"' + field.replaceAll('"', '""') + '"').join(',')).join('\r\n')
    return privateResponse(csv + '\r\n', 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': disposition,
    })
  }

  const Excel = (await import('exceljs')).default
  const workbook = new Excel.Workbook()
  const sheet = workbook.addWorksheet('Leads', { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.addRows(rows)
  sheet.columns.forEach((column,i) => { column.width = [24,28,22,14,22,9,54,64,18,13,24,32,36,16,28,16][i] })
  sheet.getRow(1).font = { bold:true, color:{ argb:'FFFFFFFF' } }
  sheet.getRow(1).fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FF263C6F' } }
  sheet.autoFilter = 'A1:P1'
  return privateResponse(new Uint8Array(await workbook.xlsx.writeBuffer()), 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': disposition,
  })
}
