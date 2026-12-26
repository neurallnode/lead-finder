import { useState } from 'react';
import { ArrowUpRight, BriefcaseBusiness, Calendar, Clock3, CopyPlus, Crosshair, Download, FileSpreadsheet, LoaderCircle, Megaphone, Pause, Play, Plus, RefreshCw, X } from 'lucide-react';
import type { Connection, Dashboard, ExportFile, Run } from '../lib/types';
import { providerNames } from '../lib/sources';
import { Badge, Dialog, Empty, SectionHead, dateLabel, pretty } from './common';
import { connectionFor, inProgress, runName, useApp } from './session';

function runProvider(data: Dashboard, run?: Run) {
  const campaign = data.campaigns.find(c => c.id === run?.campaign_id);
  return campaign?.folder_id ? ' · ' + providerNames[campaign.contact_source] : '';
}

export function mcpHint(conn: Connection, run: Run) {
  if (run.blocker === 'mcp_access_denied') return pretty('mcp_access_denied');
  if (conn.mcp_connected) return 'Apollo MCP is connected. Retry this search for profiles only.';
  return 'The API key cannot search people. Sign in with the same Apollo account to retry this search for profiles only.';
}

export function ApolloMcpButton({ conn, run }: { conn: Connection; run?: Run }) {
  const { pending, post, demo } = useApp();
  const [invalidLink, setInvalidLink] = useState(false);
  if (demo || conn.provider !== 'apollo' || conn.status === 'disabled') return null;
  if (conn.mcp_connected && run?.blocker !== 'mcp_access_denied') {
    return run ? <button className="btn primary small" disabled={pending} onClick={()=>post('runs/'+run.id+'/resume')}>
      <Play /> Retry with MCP
    </button> : <button className="btn small" disabled={pending} onClick={()=>post('connections/'+conn.id+'/mcp-disconnect',{},'Apollo MCP disconnected. Your API key is still connected.')}>
      Unlink MCP
    </button>;
  }
  const connect = async () => {
    setInvalidLink(false);
    const response = await post<{authorization_url:string}>('connections/'+conn.id+'/mcp',run ? {run_id:run.id} : {});
    if (!response) return;
    try {
      const url = new URL(response.authorization_url);
      if (url.protocol === 'https:' && url.origin === 'https://mcp.apollo.io' && !url.username && !url.password) {
        location.assign(url.href);
        return;
      }
    } catch { /* Never navigate on a malformed response. */ }
    setInvalidLink(true);
  };
  return <>
    <button className={run?'btn small primary':'btn small'} disabled={pending} onClick={connect}>Connect Apollo MCP <ArrowUpRight /></button>
    {invalidLink && <p role="alert" className="error-text">{pretty('mcp_setup_failed')}</p>}
  </>;
}

export function RunInfo({ run, history = false }: { run: Run; history?: boolean }) {
  const { data, pending, post, openRun, exportRun, demo } = useApp();
  const [confirm, setConfirm] = useState(false);
  const active = inProgress(run);
  const paused = run.status === 'paused';
  const denied = run.status==='needs_connection' && (run.blocker==='mcp_access_denied' || data.opportunities.some(o=>o.run_id===run.id && o.contact_status==='search_access_needed'));
  const conn = denied && !demo ? connectionFor(data,data.campaigns.find(c=>c.id===run.campaign_id)) : undefined;
  const mcp = conn?.provider==='apollo' && conn.status!=='disabled' ? conn : undefined;
  const people = new Set(data.opportunities.filter(o=>o.run_id===run.id).flatMap(o=>o.contacts.map(p=>p.apollo_person_id))).size;
  const control = (action: string) => post('runs/' + run.id + '/' + action);
  const p = run.progress;
  return <article className={history ? 'entry history-row' : 'entry panel run-card'}>
    <div className="line manage-lead">
      {history && <span className="big-icon"><Clock3 /></span>}
      <div>
        <div className="actions"><h3>{runName(data,run)}</h3><Badge value={denied?'search_access_needed':run.status} />
          {active && <span className="line"><LoaderCircle className="spin" />{pretty(p.stage)}</span>}
        </div>
        <p>{dateLabel(run.created_at)}{runProvider(data,run)} · {p.brands} {p.brands===1?'company':'companies'} · {people} contacts{p.pending > 0 && ' · ' + p.pending + ' pending'}</p>
        {mcp ? <p>{mcpHint(mcp,run)}</p> : run.blocker && <p className="error-text">{pretty(denied?'apollo_search_denied':run.blocker)}</p>}
        {run.next_check_at && <small>Next check {dateLabel(run.next_check_at)}</small>}
      </div>
    </div>
    <div className="run-cost"><strong>{run.credits_spent}</strong> credits used{run.credits_held > 0 && <small>{run.credits_held} held</small>}</div>
    <div className="actions">
      {history && <button className="btn small" onClick={() => openRun(run.id)}>Results <ArrowUpRight /></button>}
      {mcp && <ApolloMcpButton conn={mcp} run={run} />}
      {(active || paused || (denied && !mcp?.mcp_connected) || run.status === 'failed') && <button disabled={pending} className="btn small" onClick={() => control(active ? 'pause' : 'resume')}>
        {active ? <><Pause /> Pause</> : <><Play /> {paused ? 'Resume' : mcp ? 'Retry with API key' : denied ? 'Retry Apollo search' : 'Retry'}</>}
      </button>}
      {!['completed','cancelled','failed'].includes(run.status) &&
        <button className="btn small" disabled={pending} onClick={() => setConfirm(true)}><X /> Cancel</button>}
      {history && <button className="icon-btn" title="Export run" aria-label="Export run" onClick={() => exportRun(run.id)}><Download /></button>}
    </div>
    {confirm && <Dialog title="Cancel this run?" close={() => setConfirm(false)}>
      <div className="form-section">
        <p>New lookups will stop. Completed results are saved and any in-flight charges will still be reconciled.</p>
        <button className="btn danger" disabled={pending} onClick={async () => {
          if (await control('cancel')) setConfirm(false);
        }}>Confirm cancellation</button>
      </div>
    </Dialog>}
  </article>;
}

export function History() {
  const { data: d, refresh, edit } = useApp();
  const [filter,setFilter] = useState('All runs');
  const shown = d.runs.filter(r => filter === 'All runs' || (filter === 'Running' ? inProgress(r) : r.status === 'completed'));
  return <>
    <SectionHead title="History" description="Review completed searches and manage work in progress.">
      <button className="btn" onClick={refresh}><RefreshCw /> Refresh</button>
      <button className="btn primary" onClick={() => edit()}><Plus /> New search</button>
    </SectionHead>
    <div className="panel manage-list">
      <div className="manage-tabs" role="group" aria-label="Run status">
        {['All runs','Running','Completed'].map(name =>
          <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>{name}</button>)}
      </div>
      {shown.length ? shown.map(r => <RunInfo run={r} key={r.id} history />) :
        d.runs.length ? <Empty title={filter === 'Running' ? 'No active searches' : 'No completed searches'} button="Show all runs" action={() => setFilter('All runs')} /> :
        <Empty title="No searches yet" text="Your searches and their results will appear here." button="Discover companies" action={() => edit()} />}
    </div>
  </>;
}

function scheduleLabel(schedule: string) {
  const daily = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(schedule);
  return daily ? 'Daily at ' + daily[2].padStart(2,'0') + ':' + daily[1].padStart(2,'0') : schedule;
}

export function Automation() {
  const { data: d, pending, post, edit, openRun } = useApp();
  return <>
    <SectionHead title="Automation" description="Your computer and local worker need to be running for scheduled searches.">
      <button className="btn primary" onClick={() => edit()}><Plus /> New search</button>
    </SectionHead>
    <section className="panel manage-list">
      <div className="table-head"><h2>Saved searches <span className="count">{d.campaigns.length}</span></h2></div>
      {d.campaigns.map(c => <article className="entry automation-row" key={c.id}>
        <div className="line manage-lead">
          <span className="big-icon">{c.goal === 'jobs' ? <BriefcaseBusiness /> : c.goal === 'brand' ? <Megaphone /> : <Crosshair />}</span>
          <div>
            <div className="actions"><h3>{c.name}</h3><Badge value={c.scheduled ? 'active' : 'off'}>{c.scheduled ? 'Scheduled' : 'Manual'}</Badge></div>
            <p>{pretty(c.goal)} · {c.folder_id ? providerNames[c.contact_source] + ' · ' + (connectionFor(d,c)?.label || 'Disconnected') + ' · Max ' + c.max_credits_per_run + ' credits per run' : 'Companies only'}</p>
            <p>{scheduleLabel(c.schedule)} · {c.timezone}
              {c.allow_paid_search && ' · Paid domain search'}
              {c.folder_id && c.contact_source !== 'hunter' && (c.auto_reveal ? ' · Auto-reveal at ' + c.auto_reveal_score + '+' : ' · Manual reveal')}</p>
          </div>
        </div>
        <div className="actions">
          <button className="btn small" disabled={pending} onClick={() => post('campaigns/' + c.id + '/schedule', {enabled:!c.scheduled}, 'Schedule updated')}>
            <Calendar /> {c.scheduled ? 'Disable' : 'Enable'} schedule</button>
          <button className="btn small" onClick={() => edit(c)}><CopyPlus /> Duplicate</button>
          <button className="btn small primary" disabled={pending} onClick={async () => {
            const r = await post<Run>('campaigns/' + c.id + '/runs');
            if (r) openRun(r.id);
          }}><Play /> Run now</button>
        </div>
      </article>)}
      {!d.campaigns.length && <Empty title="Save your first search" text="Reuse your filters or set a schedule for new results." button="Create a search" action={() => edit()} />}
    </section>
  </>;
}

function downloadUrl(f: ExportFile) {
  return '/v1/exports/' + f.id + '?download=true';
}

export function ExportDialog({ id, close }: {id?: string; close: () => void}) {
  const { data: d, post, pending, navigate, demo } = useApp();
  const [run, setRun] = useState(id || d.runs[0]?.id);
  const [format, setFormat] = useState('csv');
  const count = d.opportunities.filter(v => v.run_id === run).length;
  return <Dialog title="Export results" close={close}>
    <form className="form-section" onSubmit={async e => {
      e.preventDefault();
      const result = await post<ExportFile>('exports', {run_id:run,format}, 'Export created');
      if (!result) return;
      if (result.status === 'ready') { close(); window.location.assign(downloadUrl(result)); }
      else navigate('Exports');
    }}>
      <label className="field">Search run<select value={run} onChange={e => setRun(e.target.value)}>
        {d.runs.map(v => <option value={v.id} key={v.id}>{runName(d,v)}{runProvider(d,v)} · {dateLabel(v.created_at)}</option>)}
      </select></label>
      <div className="field-grid">
        {['csv','xlsx'].map(v => <label className="check option export-format" key={v}>
          <input type="radio" name="format" checked={format === v} onChange={() => setFormat(v)} />{v === 'csv' ? 'CSV' : 'Excel (.xlsx)'}</label>)}
      </div>
      <p>Includes all permitted results from this run, regardless of table filters. Excluded records stay out. {demo && 'This file contains demo data.'}</p>
      <button disabled={!count || pending} className="btn primary"><Download /> {count ? 'Download ' + format.toUpperCase() : 'No results to export'}</button>
    </form>
  </Dialog>;
}

export function Exports() {
  const { data: d, exportRun, edit } = useApp();
  return <>
    <SectionHead title="Exports" description="Private downloads are checked for exclusions each time you access them.">
      <button className="btn primary" onClick={() => exportRun()} disabled={!d.runs.length}><Plus /> New export</button>
    </SectionHead>
    <div className="panel manage-list">
      {d.exports.length > 0 && <div className="table-head"><h2>Export files <span className="count">{d.exports.length}</span></h2></div>}
      {d.exports.map(f => <div className="entry export-row" key={f.id}>
        <div className="line manage-lead"><span className="big-icon"><FileSpreadsheet /></span>
          <div><h3>{runName(d,d.runs.find(r => r.id === f.run_id))}</h3>
            <p>{f.format.toUpperCase()}{runProvider(d,d.runs.find(r => r.id === f.run_id))}{f.expires_at && ' · Expires ' + dateLabel(f.expires_at)}</p></div>
        </div>
        <Badge value={f.status} />
        {f.status === 'ready' ? <a className="btn small" href={downloadUrl(f)}><Download /> Download</a> :
          <button className="btn small" onClick={() => exportRun(f.run_id)}>Create new file</button>}
      </div>)}
      {!d.exports.length && <div className="empty export-empty">
        <span className="big-icon"><FileSpreadsheet /></span>
        <h3>No exports yet</h3>
        <p>Choose a completed search and download it in CSV or Excel format.</p>
        {d.runs.length ? <button className="btn" onClick={() => exportRun()}><Download /> Export results</button> :
          <button className="btn" onClick={() => edit()}><Plus /> New search</button>}
      </div>}
    </div>
  </>;
}

export function Usage() {
  const { data: d, navigate, demo } = useApp();
  const s = d.settings;
  const spent = d.runs.reduce((n,r) => n + r.credits_spent,0);
  const emails = new Set(d.opportunities.flatMap(o => o.contacts.map(p => p.work_email)).filter(Boolean)).size;
  const stats = [
    ['Confirmed spend',spent + ' credits'],
    ['Credits held', d.runs.reduce((n,r) => n + r.credits_held,0)],
    ['Unique verified emails',emails],
    ['Credits per verified email', emails ? (spent/emails).toFixed(2) : '—'],
    ['Eligible opportunities',d.opportunities.filter(o => o.eligible).length],
    ['Search requests',s.searchQueries], ['Search cost',demo ? 'Simulated' : '$' + Number(s.searchCost || 0).toFixed(4)],
    ['Duplicate lookups avoided',s.duplicateLookups], ['Excluded results',s.suppressed],
    ['Provider failures',s.failures], ['Unresolved operations',s.unresolved],
    ['Oldest pending job', s.oldestPendingMinutes != null ? s.oldestPendingMinutes + ' min' : '—'],
  ];
  return <>
    <SectionHead title="Usage" description={demo ? 'These credits and provider requests are simulated.' : 'Monitor your credit usage and provider costs.'}>
      <button className="btn" onClick={() => navigate('History')}>History <ArrowUpRight /></button>
    </SectionHead>
    <dl className="panel usage-stats">
      {stats.slice(0,4).map(([k,v]) => <div key={String(k)}><dt>{String(k)}</dt><dd>{String(v)}</dd></div>)}
    </dl>
    <div className="two-panels manage-list">
      <section className="panel"><div className="table-head"><h2>Workspace totals</h2></div>
        {stats.slice(4).map(([k,v]) => <div className="entry compact" key={String(k)}>{String(k)}<strong>{String(v ?? '—')}</strong></div>)}
      </section>
      <div className="stack">
        <section className="panel"><div className="table-head"><h2>Account balances</h2></div>
          {d.connections.map(v => <div key={v.id} className="entry compact">
            <div><h3>{v.label}</h3><p>{providerNames[v.provider]} · {v.team_hint} · {pretty(v.status)}</p></div>
            <strong>{v.status === 'disabled' ? 'Disconnected' : v.available === null ? 'Unknown' : v.available.toLocaleString('en-US') + ' available'}</strong>
          </div>)}
          <div className="foot-note">{d.connections.length ? 'Shared balances count once in the total.' : 'No connected accounts.'} <button className="text-btn" onClick={() => navigate('Connections')}>Manage connections</button></div>
        </section>
        <section className="panel"><div className="table-head"><h2>Credits on hold</h2></div>
          {d.runs.some(r => r.credits_held > 0) ? d.runs.filter(r => r.credits_held > 0).map(r =>
            <div className="entry compact" key={r.id}>
              <div><h3>{runName(d,r)} · {r.credits_held} held</h3><p>{pretty(r.blocker || r.status)}</p></div>
              <button className="text-btn" onClick={() => navigate('History')}>Review</button>
            </div>) : <div className="foot-note">No pending charges.</div>}
        </section>
      </div>
    </div>
  </>;
}
