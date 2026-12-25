import { useState } from 'react';
import {
  ArrowDownUp, ArrowUpRight, Building2, CheckCircle2, ChevronLeft, ChevronRight, Download, ExternalLink,
  Globe2, MailCheck, MapPin, Plus, Search, ShieldCheck, SlidersHorizontal, Target, UsersRound,
} from 'lucide-react';
import type { Contact, Opportunity } from '../lib/types';
import { providerNames, providers } from '../lib/sources';
import { Badge, CopyButton, Dialog, Empty, Mark, Pick, Score, SectionHead, dateLabel, initials, pretty } from './common';
import { connectionFor, inProgress, runName, useApp, type Page } from './session';
import { RunInfo } from './work';

const regions = new Intl.DisplayNames('en', { type: 'region' });
export function market(v?: string | null) {
  return v === 'global' ? 'Global' : v && /^[A-Z]{2}$/.test(v) ? regions.of(v) || v : v || 'Unknown';
}
const uniqueBy = <T,>(items: T[], key: (item: T) => string) => {
  const seen = new Set<string>();
  return items.filter(v => {
    const k = key(v);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
};
const distinct = (items: string[]) => [...new Set(items)].filter(Boolean).sort();
const pair = (k: string): [string, string] => [k, pretty(k)];
const personKey = (p: Contact) => p.source + '|' + p.apollo_person_id;

function Metrics({ rows, pool }: { rows: Opportunity[]; pool: Opportunity[] }) {
  const { navigate } = useApp();
  const people = uniqueBy(pool.flatMap(o => o.contacts), personKey);
  const metrics = [
    { label: 'Companies', total: new Set(rows.map(o => o.domain)).size, Icon: Building2, page: 'Companies' },
    { label: 'High matches', total: rows.filter(o => o.score >= 70).length, Icon: Target, page: null },
    { label: 'Contacts found', total: people.length, Icon: UsersRound, page: 'Contacts' },
    { label: 'Verified emails', total: new Set(people.map(p => p.work_email).filter(Boolean)).size, Icon: MailCheck, page: null },
  ] as const;
  return <div className="panel metrics">{metrics.map(({ label, total, Icon, page }) => (
    <div key={label} className="metric">
      <span><Icon aria-hidden="true" />{label}{page && <ArrowUpRight aria-hidden="true" />}</span>
      <strong>{total.toLocaleString('en-US')}</strong>
      {page && <button onClick={() => navigate(page)} aria-label={'View ' + label} />}
    </div>
  ))}</div>;
}

function emailState(o: Opportunity, p?: Contact) {
  return p?.work_email ? 'verified_work' : p?.status || o.contact_status;
}

function ResultRow({ o, p, contacts, open }: {o: Opportunity; p?: Contact; contacts: boolean; open: () => void}) {
  const company = <span className="company-summary">
    <span className="result-name"><strong title={o.brand}>{o.brand}</strong><small title={o.domain}>{o.domain}</small></span>
    <small className="company-meta">
      {o.industry && <span title={o.industry}><Building2 />{o.industry}</span>}
      <span>{o.market === 'global' ? <Globe2 /> : <MapPin />}{market(o.market)}</span>
    </small>
  </span>;
  const person = <span className="lines">
    <strong>{p ? p.name || 'Masked name' : '—'}</strong>
    <small title={p?.job_title || undefined}>{p?.job_title || (p ? 'Role unavailable' : pretty(o.contact_status))}</small>
    {contacts && <small className="compact-company">{o.brand}</small>}
  </span>;
  return <tr onClick={open}>
    <td><button className="org" aria-label={'View ' + o.brand} onClick={e => {e.stopPropagation(); open();}}>
      {contacts ? <><span className="person-mark" aria-hidden="true">{initials(p?.name || '')}</span>{person}</> :
        <><Mark name={o.brand} domain={o.domain} />{company}</>}
    </button></td>
    <td className="secondary-cell">{contacts ? company : person}</td>
    <td className="opportunity-cell"><Badge value={o.deal} /></td>
    <td><Score value={o.score} /></td>
    <td>{contacts && p?.work_email ? <span className="lines email-detail"><strong title={p.work_email}>{p.work_email}</strong>
      <small className="green"><CheckCircle2 /> Verified · {providerNames[p.source]}</small></span> :
      <span className="lines"><Badge value={emailState(o,p)} />{contacts && p && <small>{providerNames[p.source]}</small>}</span>}</td>
    <td><ChevronRight size={16} /></td>
  </tr>;
}

export function Results({ page, run, selectRun }: {page: Page; run: string; selectRun: (id:string) => void}) {
  const { data: d, openCompany, edit, exportRun, navigate } = useApp();
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(false);
  const reset = { industry: '', deal: '', status: '', market: '', source: '', provider: '', score: '', days: '' };
  const [f, set] = useState(reset);
  const [sort, setSort] = useState('score');
  const [index, setIndex] = useState(0);
  const patch = (key: keyof typeof f, value: string) => { set({ ...f, [key]: value }); setIndex(0); };
  const filterCount = Object.values(f).filter(Boolean).length;
  const contacts = page === 'Contacts';
  const home = page === 'Overview';
  const selected = d.runs.find(r => r.id === run);
  const current = selected ?? d.runs.find(inProgress);
  const pool = d.opportunities.filter(o => (!run || o.run_id === run) && (!f.provider || o.contacts.some(p=>p.source===f.provider)));
  const rows = uniqueBy(pool, o => o.domain + '|' + o.deal);
  const base = contacts ? uniqueBy(pool.flatMap(o => o.contacts.map(p => ({ o, p }))), r => personKey(r.p))
    : rows.map(o => ({ o, p: o.contacts[0] }));
  const source = base.filter(({ o, p }) =>
    (!q || [o.brand, o.domain, o.industry, p?.job_title, p?.work_email, p?.name].some(s => s?.toLowerCase().includes(q.trim().toLowerCase()))) &&
    (!f.industry || o.industry === f.industry) && (!f.deal || o.deal === f.deal) &&
    (!f.market || o.market === f.market) && (!f.status || emailState(o, p) === f.status) &&
    (!f.source || o.evidence.some(e => e.source === f.source)) &&
    (!f.days || o.evidence.some(e => e.event_date && Date.parse(e.event_date) >= Date.now() - Number(f.days) * 86400000)) &&
    (!f.score || o.score >= Number(f.score)));
  if (sort === 'score') source.sort((a,b) => b.o.score - a.o.score);
  if (sort === 'az') source.sort((a,b) => a.o.brand.localeCompare(b.o.brand));
  const perPage = 10;
  const start = Math.min(index, Math.max(0, Math.floor((source.length - 1) / perPage))) * perPage;
  const list = source.slice(start, start + perPage);
  const title = contacts ? 'People' : 'Opportunities';
  const clear = () => { setQ(''); set(reset); setIndex(0); };
  const runPicker = page === 'Companies' && <Pick label="Search run" value={run} onChange={v => { selectRun(v); clear(); }}
    options={[['','All searches'], ...d.runs.map((r): [string,string] => [r.id, runName(d,r) + ' · ' + dateLabel(r.created_at)])]} />;
  const filter = (key: keyof typeof f, label: string, options: [string,string][]) =>
    <label className="field">{label}<Pick label={label} value={f[key]} onChange={v => patch(key,v)} options={options} /></label>;
  return <>
    <SectionHead title={page} description={home ? 'Track your companies, contacts and verified work emails.' :
      contacts ? 'Review people and work emails across your contact providers.' :
      'Compare scores and review the evidence behind each match.'}>
      <button className="btn" onClick={() => exportRun(run)} disabled={!d.runs.length}><Download /> Export</button>
      <button className="btn primary" onClick={() => edit()}><Plus /> New search</button>
    </SectionHead>
    {home && <Metrics rows={rows} pool={pool} />}
    {current && <RunInfo run={current} />}
    <section className="panel results">
      <div className="table-head">
        <h2>{title} <span className="count">{source.length}</span></h2>
        <div className="tools">
          <label className="search"><Search aria-hidden="true" /><input value={q} type="search"
            placeholder={contacts ? 'Search contacts…' : 'Search companies…'}
            aria-label={contacts ? 'Search contacts' : 'Search companies'}
            onChange={e => { setQ(e.target.value); setIndex(0); }} /></label>
          <button className={'btn' + (filters || filterCount ? ' active' : '')} onClick={() => setFilters(!filters)} aria-expanded={filters}>
            <SlidersHorizontal /> Filters {filterCount > 0 && <span>{filterCount}</span>}
          </button>
          <span className="sort"><ArrowDownUp /><Pick label="Sort results" value={sort} onChange={v => { setSort(v); setIndex(0); }}
            options={[['score','Top score'],['recent','Newest'],['az','Company A–Z']]} /></span>
        </div>
      </div>
      {!filters && selected && runPicker && <div className="filters">{runPicker}</div>}
      <div className="result-grid">
        {filters && <aside className="filter-rail" aria-label="Filters">
          <div className="between"><h3>Filters</h3><button className="text-btn" onClick={clear}>Clear filters</button></div>
          {runPicker && <label className="field">Search run{runPicker}</label>}
          {filter('industry','Industry',[['','All industries'], ...distinct(rows.map(o => o.industry)).map(pair)])}
          {filter('market','Market',[['','All markets'], ...distinct(rows.map(o => o.market || '')).map((v): [string,string] => [v,market(v)])])}
          {filter('deal','Opportunity type',[['','All types'], ...distinct(rows.map(o => o.deal)).map(pair)])}
          {filter('score','Minimum score',[['','Any score'],['90','90+'],['70','70+'],['50','50+']])}
          {filter('status','Contact status',[['','All statuses'], ...distinct(base.map(({o,p}) => emailState(o,p))).map(pair)])}
          {filter('provider','Contact provider',[['','All providers'], ...providers.map((v): [string,string] => [v,providerNames[v]])])}
          {filter('source','Evidence source',[['','All sources'],['meta','Meta'],['google','Google']])}
          {filter('days','Evidence age',[['','Any date'],['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days']])}
        </aside>}
        <div className="result-list">
      {!list.length ? <Empty title={q || filterCount ? 'No results match your filters' : contacts ? 'No contacts yet' : 'No companies here yet'}
        text={q || filterCount ? 'Try a different name or relax the filters.' :
          current && inProgress(current) ? 'Your results will appear here as the worker finds them.' :
          contacts ? 'Select a connected folder in Discover to search for people.' : 'Start a search to discover companies.'}
        action={q || filterCount ? clear : contacts && !d.connections.length ? () => navigate('Connections') : () => edit()}
        button={q || filterCount ? 'Clear filters' : contacts && !d.connections.length ? 'Connections' : 'New search'} /> :
        <div className="table-wrap"><table className={contacts ? 'leads people' : 'leads'}>
          <thead><tr><th>{contacts ? 'Contact' : 'Company'}</th><th className="secondary-cell">{contacts ? 'Company' : 'Top contact'}</th>
            <th className="opportunity-cell">Opportunity</th><th>Score</th><th>Email status</th><th aria-label="Details" /></tr></thead>
          <tbody>{list.map(({ o, p }) => <ResultRow key={contacts ? personKey(p) : o.id} o={o} p={p}
            contacts={contacts} open={() => openCompany(o.id)} />)}</tbody>
        </table></div>}
      {!!list.length && <div className="table-footer">
        <span>Showing {start + 1}–{start + list.length} of {source.length}</span>
        <div className="actions">
          <button className="btn small" disabled={start === 0} onClick={() => setIndex(start/perPage - 1)} aria-label="Previous page"><ChevronLeft /></button>
          <span>Page {start/perPage + 1} of {Math.ceil(source.length / perPage)}</span>
          <button className="btn small" disabled={start + perPage >= source.length} onClick={() => setIndex(start/perPage + 1)} aria-label="Next page"><ChevronRight /></button>
        </div>
      </div>}
        </div>
      </div>
    </section>
  </>;
}

export function CompanyDrawer({ id, close }: { id: string; close: () => void }) {
  const { data: d, post, pending, demo, navigate } = useApp();
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, choose] = useState('first');
  const [limit, setLimit] = useState(1);
  const [confirm, setConfirm] = useState(false);
  const o = d.opportunities.find(v => v.id === id);
  if (!o) return <Dialog title="Company details" close={close} drawer><Empty title="No longer available" /></Dialog>;
  const run = d.runs.find(v => v.id === o.run_id);
  const c = d.campaigns.find(v => v.id === run?.campaign_id);
  const conn = connectionFor(d, c);
  const remaining = Math.max(0, (c?.max_credits_per_run || 0) - (run?.credits_held || 0) - (run?.credits_spent || 0));
  const fresh = o.contacts.filter(v => !v.work_email && (!v.status || ['ready','candidate','unrevealed'].includes(v.status)));
  const chosen = fresh.filter(v => selected.includes(v.apollo_person_id)).map(v => v.apollo_person_id);
  const count = mode === 'first' ? Math.min(1, fresh.length) : mode === 'selected' ? chosen.length : fresh.length;
  const use = Math.min(limit || 0, count, remaining);
  const allowed = demo || Boolean(d.settings.spendEnabled && d.settings.priceConfirmed);
  const reveal = async () => {
    const result = await post('opportunities/' + id + '/reveal', {
      mode:mode === 'first' && fresh[0] !== o.contacts[0] ? 'selected' : mode, max_credits: limit,
      ...(mode === 'selected' && { apollo_person_ids: chosen }),
      ...(mode === 'first' && fresh[0] !== o.contacts[0] && { apollo_person_ids:[fresh[0].apollo_person_id] }),
    }, 'Lookup requested. Track progress in History.');
    if (result) { setSelected([]); choose('first'); }
  };
  return <Dialog title="Company details" close={close} drawer>
    <div className="detail">
      <div className="company-title">
        <Mark name={o.brand} domain={o.domain} /><div><h2>{o.brand}</h2><p>{o.domain} · {market(o.market)}</p></div>
        <Score value={o.score} />
      </div>
      <div className="actions"><Badge value={o.deal} /><span>{o.industry}</span></div>
      {o.business_summary && <p>{o.business_summary}</p>}
      <section>
        <h3>Match score <span>{o.score}/100</span></h3>
        <div className="points">{Object.entries(o.score_breakdown).map(([key, value]) =>
          <div key={key}>{key === 'active' ? 'Active ads' : pretty(key)} <b>+{value}</b></div>)}</div>
      </section>
      <section><h3>Evidence <span>{o.evidence.length} sources</span></h3>
        {o.evidence.map((e,i) => <div className="evidence" key={i}>
          <div className="source"><b>{pretty(e.source)}</b>
            <small>Checked {dateLabel(e.observed_at,false)}</small>
            {e.url.startsWith('https://') && <a href={e.url} target="_blank" rel="noreferrer noopener">
              Source <ExternalLink /></a>}
          </div>
          <p>{e.signal}</p>
          {e.event_date && <small>Event on {dateLabel(e.event_date,false)}</small>}
        </div>)}
        <small>Meta coverage · {o.meta_coverage === 'unknown' ? 'Unknown' : pretty(o.meta_coverage)}</small>
      </section>
      <section>
        <h3>{conn ? providerNames[conn.provider] + ' contacts' : 'Contacts'} <Badge value={o.contact_status} /></h3>
        {o.contacts.map(p => <div key={p.apollo_person_id} className="candidate">
          {mode === 'selected' && <input aria-label={'Select ' + (p.name || p.job_title || 'candidate')} type="checkbox"
            checked={chosen.includes(p.apollo_person_id)} disabled={!fresh.includes(p)}
            onChange={e => setSelected(e.target.checked ? [...selected,p.apollo_person_id] : selected.filter(v => v !== p.apollo_person_id))} />}
          <div>
            <strong>{p.name || 'Masked name'}</strong><p>{p.job_title || 'Title unavailable'}</p>
            {p.work_email ? <>
              <div className="verified"><CheckCircle2 />{p.work_email}<CopyButton text={p.work_email} /></div>
              <small>{providerNames[p.source]} verified · {dateLabel(p.observed_at,false)}</small>
            </> : <small>{pretty(p.status || o.contact_status)}</small>}
          </div>
        </div>)}
        {!o.contacts.length && <p>{pretty(o.contact_status)}. {conn ? 'Review the run in History.' : 'Choose a connected folder when starting a new search.'}</p>}
        {!!fresh.length && conn?.provider !== 'hunter' && <div className="reveal">
          <div className="field-grid">
            <label className="field">Reveal
              <Pick label="Reveal mode" value={mode} onChange={v => {choose(v);setLimit(v === 'all_eligible' ? Math.max(1,Math.min(remaining,fresh.length)) : 1);}}
                options={[['first',fresh[0] === o.contacts[0] ? 'Top match' : 'Next match'],['selected','Selected people'],['all_eligible','All eligible']]} />
            </label>
            <label className="field">Credit cap
              <input type="number" min={1} max={Math.max(remaining,1)} value={limit || ''} onChange={e => setLimit(Number(e.target.value))} />
            </label>
          </div>
          <p>{conn?.available ?? '—'} available · {remaining} left in run · {o.contacts.length - fresh.length} skipped</p>
          {!allowed ? <button className="text-btn" onClick={() => navigate('Settings')}>Enable live spending <ArrowUpRight /></button> :
            <button className="btn primary" onClick={reveal}
              disabled={pending || use < 1 || !Number.isInteger(limit) || limit > remaining || !conn || !!o.needs_review || ['cancelled','failed','paused'].includes(run?.status || '')}>
              <ShieldCheck />{remaining === 0 ? 'Run budget reached' : count === 0 ? 'Select people above' :
                (conn?.available === 0 ? 'Queue lookup' : 'Reveal email' + (count > 1 ? 's' : '')) + ' · Up to ' + use + (use === 1 ? ' credit' : ' credits')}
            </button>}
          <small>{demo ? 'Demo credits only. ' : ''}An eligible lookup may cost a credit even if no verified email is returned.</small>
        </div>}
        {conn?.available === 0 && <p className="notice warn">Credits used. Your lookups are saved.
          <button className="text-btn" onClick={() => navigate('Connections')}>Manage connections</button>
        </p>}
      </section>
      <div className="between"><button className="text-btn" onClick={() => navigate('History')}>View history <ArrowUpRight /></button>
        <button className="text-btn danger" onClick={() => setConfirm(!confirm)}>Exclude domain</button></div>
      {confirm && <div className="notice warn">Stop future lookups of {o.domain} and exclude it from downloads?
        <button disabled={pending} className="btn small" onClick={async () => {
          if (await post('suppressions', {kind:'domain',value:o.domain}, 'Domain excluded')) close();
        }}>Confirm exclusion</button>
      </div>}
    </div>
  </Dialog>;
}
