import { useRef, useState } from 'react';
import { applyCorrections, corrections } from '../lib/intent';
import { readPreferences, useInterpret, writePreferences } from './interpret';
import { industries } from '../lib/filters';
import { ArrowRight, BriefcaseBusiness, ChevronDown, Crosshair, Megaphone, Plus, SlidersHorizontal, Building2, Layers3, Maximize2, Minimize2, ShieldCheck, Bookmark, Globe2 } from 'lucide-react';
import type { Campaign, Dashboard, Goal, Run } from '../lib/types';
import { briefLimit, readBrief } from '../lib/brief';
import { paidSearch, providerNames } from '../lib/sources';
import { Flight } from './flight';
import { useApp } from './session';

const choices = [
  { id: 'brand', label: 'Brand deals', Icon: Megaphone },
  { id: 'jobs', label: 'Job search', Icon: BriefcaseBusiness },
  { id: 'custom', label: 'Custom goal', Icon: Crosshair },
] as const;
export const split = (s: string) => [...new Set(s.split(/[,;\n]/).map(t => t.trim()).filter(Boolean))];
export const list = (settings: Dashboard['settings'], field: string, fallback: string[]) =>
  Array.isArray(settings[field]) ? settings[field] as string[] : fallback;
export const initialTopics = ['AI video','AI coding','AI productivity'];
const toTime = (cron: string) => {
  const [min,hour] = cron.split(' ');
  return hour.padStart(2,'0') + ':' + min.padStart(2,'0');
};

export function Discover({ draft }: { draft?: Campaign }) {
  const [selected, setSelected] = useState<Goal | undefined>(draft?.goal);
  const [query, setQuery] = useState(draft?.description || draft?.topics.join(', ') || '');
  const { data: d, session, post, pending, demo, openRun, navigate, openConnection } = useApp();
  const { settings: s } = d;
  const accounts = d.connections.filter(v => demo ? v.status !== 'disabled' :
    v.provider === 'apollo' && ['active','waiting_credit','unknown'].includes(v.status));
  const folders = d.folders.flatMap(f => {
    const account = accounts.find(v => v.id === f.connection_id);
    return account ? [{key:f.id, name:f.name, account, create:false}] : [];
  });
  // A connected account can be used even if the user skipped folder setup.
  if (!demo) for (const account of accounts) {
    if (!folders.some(f => f.account.id === account.id)) {
      folders.push({key:account.id, name:'Apollo contacts', account, create:true});
    }
  }
  const preferred = demo ? folders[0] : folders.find(f => f.account.status === 'active') ?? folders[0];
  const editor = useRef<HTMLTextAreaElement>(null);
  const folderPicker = useRef<HTMLSelectElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [sector, setSector] = useState<string | undefined>(draft?.industry);
  const {busy,result} = useInterpret(session,query);
  const suggestions = readBrief(query,result,selected,sector);
  const suggestion = suggestions.match;
  const goal = suggestion.goal;
  const brand = goal === 'brand', jobs = goal === 'jobs';
  const [keywords, setKeywords] = useState<string | undefined>(draft?.topics.join(', '));
  const [region, setRegion] = useState<string | undefined>(draft?.markets.join(', '));
  const [companyInput, setCompanies] = useState<string | undefined>(draft?.companies.join(', '));
  const companies = companyInput ?? suggestions.companies.join(', ');
  const [edited, setRoles] = useState<string | undefined>(draft?.roles.length ? draft.roles.join(', ') : undefined);
  const [reset, setReset] = useState(false);
  const memoryKey = 'lf-titles-v1.' + session.mode + '.' + suggestion.id;
  const preferences = reset ? undefined : readPreferences(memoryKey);
  const roles = edited ?? applyCorrections(suggestion.roles,preferences).join(', ');
  const roleList = split(roles);
  const markets = region ?? (suggestions.markets.length ? suggestions.markets : list(s,'markets',['IN'])).join(', ');
  const industry = suggestions.industry;
  const topics = keywords ?? suggestions.topics;
  const name = [split(topics)[0] || 'Search', markets].join(' · ').slice(0,120);
  const [chosenFolder, setFolder] = useState(draft?.folder_id === null ? '' :
    folders.find(f => f.key === draft?.folder_id)?.key ?? preferred?.key);
  const choice = chosenFolder ?? preferred?.key ?? '';
  const selectedFolder = folders.find(f => f.key === choice) ?? folders.find(f => f.account.id === choice);
  const folder = selectedFolder?.key ?? choice;
  const [auto, setAuto] = useState(false);
  const [limit, setLimit] = useState(draft?.max_credits_per_run ?? 5);
  const [scheduled, setScheduled] = useState(false);
  const [advanced, setAdvanced] = useState(Boolean(draft && !/^\d+ \d+ \* \* \*$/.test(draft.schedule)));
  const [issue, setIssue] = useState('');
  const [saved, setSaved] = useState<{id: string; fingerprint: string}>();
  const conn = selectedFolder?.account;
  const provider = conn?.provider ?? 'apollo';
  const billed = paidSearch(provider);
  const [approved, setApproved] = useState(false);
  const direct = !demo && goal === 'custom';
  const companyList = split(companies);
  const domainsOnly = !!companyList.length && companyList.every(c => {
    const host = c.replace(/^https?:\/\//i,'').split('/')[0].replace(/^www\./i,'').replace(/\.$/,'');
    return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)
      && !/\.(local|internal|example|localhost|invalid|home|test|onion|arpa|lan|corp)$/i.test(host);
  });
  const noGoogle = !demo && !s.googleConfigured;
  const checkCareers = noGoogle && jobs;
  const directDomains = direct && domainsOnly;
  const manualOnly = directDomains || (noGoogle && !jobs);
  const sourceSummary = demo ? 'Demo \u00b7 No real charges' : checkCareers ? 'Company careers pages' :
    directDomains ? 'Direct domain search' : noGoogle ? 'Company websites' : 'Google searches may cost money';
  const missingBalance = conn?.available === null;
  const autoReveal = !!conn && provider !== 'hunter' && !manualOnly && !missingBalance;
  const allowSpend = !missingBalance && (demo || Boolean(s.spendEnabled && s.priceConfirmed));
  async function save(form: HTMLFormElement, start: boolean) {
    if (busy) return;
    if (folder && !conn) return setIssue('Select an active folder under Advanced options.');
    if (billed && missingBalance) return setIssue('Check the ' + providerNames[provider] + ' balance in Connections before starting a paid search.');
    if (billed && !allowSpend) return setIssue('Enable spending and confirm provider pricing in Settings first.');
    if (billed && !approved) return setIssue('Approve the domain search cost below or select a different folder.');
    if (folder && (!roleList.length || roleList.length > 50 || roleList.some(r=>r.length>120))) return setIssue('Choose 1 to 50 titles, up to 120 characters each.');
    if (checkCareers && start && (!domainsOnly || companyList.length > 12)) return setIssue('Enter 1 to 12 company domains to check careers pages, or see Connections for Google search setup.');
    if (noGoogle && start && !jobs && !companyList.length) return setIssue('Enter a company name or domain, or configure DataForSEO to find companies automatically.');
    if (noGoogle && start && !directDomains && companyList.length>12) return setIssue('Check up to 12 companies at a time without DataForSEO.');
    if (companyList.length>50 || companyList.some(c=>c.length>120)) return setIssue('Enter up to 50 company names, up to 120 characters each.');
    const values = new FormData(form);
    const get = (key: string) => String(values.get(key) || '').trim();
    const [hour, min] = (get('time') || '09:00').split(':').map(Number);
    const input: Omit<Campaign, 'id'> = {
      name:get('name') || name, goal, folder_id:folder || null, industry:industry.trim(), companies:companyList, roles:folder ? roleList : [],
      description:query.trim(), topics:split(topics), markets:split(markets.toUpperCase()), languages:split(get('languages')),
      allow_global_eligible: values.has('global'), platform:get('platform'), deal:brand ? 'paid_sponsorship' : jobs ? 'hiring' : 'custom',
      schedule:get('cron') || [min,hour,'*','*','*'].join(' '), timezone:get('timezone'), scheduled,
      contact_source:provider, allow_paid_search:billed && approved && allowSpend,
      daily_brand_target:Number(get('target')), auto_reveal_score:Number(get('score') || '70'),
      primary_per_brand:1, backup_per_brand:Number(get('backups')), auto_reveal:autoReveal && auto && allowSpend,
      max_credits_per_run:folder ? limit : 0, on_zero_credits:'wait',
    };
    if (!input.description) return setIssue('Tell us what you are looking for.');
    if (!input.topics.length || input.topics.length > 50 || input.topics.some(t => t.length > 120)) return setIssue('In Advanced options, enter up to 50 keywords of 120 characters each.');
    if (!input.markets.length || input.markets.some(m => !/^[A-Z]{2}$/.test(m))) return setIssue('Use two-letter market codes such as IN, US or GB.');
    if (!input.topics.length || !input.languages.length) return setIssue('Add a topic and language to search.');
    try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }); } catch { return setIssue('Check the time zone. Use an IANA name like Asia/Kolkata.'); }
    setIssue('');
    if (selectedFolder?.create) {
      const created = await post<{id:string}>('folders', { name:selectedFolder.name, connection_id:selectedFolder.account.id });
      if (!created) return;
      setFolder(created.id);
      input.folder_id = created.id;
    }
    const fingerprint = JSON.stringify(input);
    const campaign = saved?.fingerprint === fingerprint ? saved : await post<{id:string}>('campaigns', input);
    if (!campaign) return;
    if (folder && edited !== undefined && !draft) writePreferences(memoryKey,corrections(suggestion.roles,roleList));
    setSaved({ id:campaign.id, fingerprint });
    if (!start) { navigate('Automation'); return; }
    const run = await post<Run>('campaigns/' + campaign.id + '/runs', {}, 'Search started');
    if (run) openRun(run.id);
  }
  function updateQuery(value: string) {
    setQuery(value);
    setApproved(false);
    setAuto(false);
    setRoles(undefined);
    setReset(false);
    setKeywords(undefined);
    setIssue('');
  }
  return <div className="discover-page">
    <header className="discover-hero">
      <Flight />
      <h1 aria-label="Discover">Discover <span>new leads</span></h1>
      <p>{demo ? 'Tell us about yourself and who you want to reach.' :
        jobs ? 'Tell us what role you want and where you want to work.' :
        'Describe your ideal companies and who you want to reach.'}</p>
      </header>
    <div className="goals" role="group" aria-label="Search goal">
        {choices.map(({ id, label, Icon }) =>
          <button type="button" key={id} className="goal" aria-pressed={goal === id} onClick={() => {
            setSelected(id);
            if (goal !== id) { setRoles(undefined); setKeywords(undefined); setReset(false); setAuto(false); setApproved(false); setIssue(''); }
          }}><Icon />{label}</button>)}
      </div>
    <form className="quick-search panel" onSubmit={e => {
      e.preventDefault();
      void save(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'save');
    }}>
    <div className="quick-main">
      <div className="brief-field">
        <div className="between">
          <label htmlFor="search-request">What are you looking for?</label>
          <button type="button" className="expand-brief" aria-expanded={expanded} aria-controls="search-request"
            aria-label={expanded ? 'Collapse writing area' : 'Expand writing area'}
            onClick={() => {setExpanded(!expanded); editor.current?.focus();}}>
            {expanded ? <Minimize2 /> : <Maximize2 />}<span>{expanded ? 'Collapse' : 'Expand'}</span>
          </button>
        </div>
        <div className="brief-editor" data-expanded={expanded}>
          <textarea ref={editor} id="search-request" rows={6} value={query} onChange={e => updateQuery(e.target.value)}
            required maxLength={briefLimit} aria-describedby="brief-count" autoComplete="off" />
          <div className="between editor-info">
            <small><ShieldCheck />Processed locally</small>
            <small id="brief-count" className={query.length === briefLimit ? 'danger' : ''}>
              {query.length.toLocaleString('en-US')} / {briefLimit.toLocaleString('en-US')}
            </small>
          </div>
        </div>
      </div>
      <div className="field-grid brief-filters">
        <label className="field">Industry
          <span><Layers3 /><input list="industries" autoComplete="off" value={industry} onChange={e => setSector(e.target.value)} placeholder="Any industry" maxLength={180} /></span>
        </label>
        <datalist id="industries">{industries.map(name=><option key={name} value={name} />)}</datalist>
        <label className="field">Company names or domains
          <span><Building2 /><input value={companies} onChange={e => { setCompanies(e.target.value); setApproved(false); setIssue(''); }}
            placeholder={checkCareers ? 'Company domains, separated by commas' : noGoogle ? 'Names or domains, separated by commas' : 'Optional, separate with commas'} /></span>
        </label>
      </div>
      {!demo && <div className="search-sources">
        <div>
          <strong>{jobs ? 'Hiring companies' : 'Companies'}</strong>
          <small>{checkCareers ? 'Enter up to 12 company domains to check their careers pages for matching openings.' :
            jobs ? 'We search websites for companies hiring for your role.' :
            directDomains ? 'We use the company domains you entered and skip Google.' :
            noGoogle ? 'Enter 1 to 12 company names or domains. We check their websites.' :
            'We search websites for companies that match your request.'}
            {noGoogle && brand && ' Sponsorship is unconfirmed.'}
            {!noGoogle && direct && !domainsOnly && ' Enter only domains to skip Google.'}</small>
        </div>
        <div>
          <strong>{conn ? jobs ? 'Recruiters and HR teams on Apollo' : 'Contacts on Apollo' : 'Companies only'}</strong>
          <small>{conn ? 'Only Apollo supplies names, job titles, work emails and phone numbers.' :
            folders.length ? 'Contact search is off. Choose an Apollo folder to include people.' :
            'Connect Apollo to find people by job title and reveal emails and phone numbers.'}
            {conn && manualOnly && ' Reveal contact details manually.'}
            {selectedFolder?.create && ' Saving or starting creates an Apollo contacts folder.'}</small>
        </div>
      </div>}
      {query.trim() && <div className="interpretation">
        <div className="between">
          <strong role="status">{busy ? 'Reading your request locally...' :
            suggestion.uncertain ? 'Check the goal and keywords' : suggestion.label}</strong>
          <small>{busy ? '' : result.engine === 'minilm' ? 'Local ML' : 'Local rules'}</small>
        </div>
        {!busy && folder && <details className="role-preview">
          <summary><span>{roleList.slice(0,3).join('  /  ') || 'Choose titles'}</span>
            <b>Edit titles ({roleList.length})</b></summary>
          <label className="field">Contact job titles
            <textarea rows={4} value={roles} onChange={e => setRoles(e.target.value)} />
          </label>
          <div className="between">
            <small>Separate titles with commas. {jobs && 'Only recruiting roles qualify. '}
              {!draft && 'Saving a search remembers title edits for this type of request in this browser.'}</small>
            <button className="text-btn" type="button" onClick={()=>{
              writePreferences(memoryKey); setReset(true); setRoles(undefined);
            }}>Reset titles</button>
          </div>
        </details>}
      </div>}
      {query.trim() && !busy && <small className="search-terms">Search terms &middot; {topics}</small>}
    </div>
    <details className="quick-advanced">
      <summary><SlidersHorizontal /> Advanced options <ChevronDown /></summary>
      <section className="form-section">
        <h2>Filters</h2>
        <div className="field-grid">
          <label className="field">Search name<input name="name" maxLength={120} defaultValue={draft ? (draft.name + ' copy').slice(0,120) : ''} placeholder={name} /></label>
          <label className="field full">{brand ? 'Topics' : jobs ? 'Roles you want to apply for' : 'Service or keywords'}
            <input value={topics} onChange={e => setKeywords(e.target.value)} />
            <small>Separate multiple values with commas.</small>
          </label>
          <label className="field">Markets<input value={markets} onChange={e => setRegion(e.target.value)} required placeholder="IN, US, GB" />
            <small>Use two-letter country codes.</small></label>
          <label className="field">Languages<input name="languages" defaultValue={(draft?.languages || list(s,'languages',['en'])).join(', ')} required />
            <small>Use language codes like en, hi.</small></label>
          {brand && <label className="field">Platform<input required maxLength={120} name="platform" defaultValue={draft?.platform || 'Instagram Reels'} /></label>}
          <label className="field">Company target<input required name="target" type="number" min="1" max="500" defaultValue={draft?.daily_brand_target || 50} /></label>
          <label className="check full"><input type="checkbox" name="global" defaultChecked={draft?.allow_global_eligible ?? true} /> Include globally eligible companies</label>
        </div>
      </section>
      <section className="form-section">
        <div className="between"><h2>{demo ? 'Contact provider' : 'Apollo contacts'}</h2>
          <button type="button" className="text-btn" onClick={() => openConnection(!!accounts.length)}><Plus />{accounts.length ? 'New folder' : demo ? 'Connect provider' : 'Connect Apollo'}</button>
        </div>
        <div className="field-grid">
          <label className="field full">Folder
            <select ref={folderPicker} value={folder} onChange={e => { setFolder(e.target.value); setAuto(false); setApproved(false); setIssue(''); }}>
              <option value="">Companies only · No contact search</option>
              {folder && !conn && <option value={folder} disabled>Folder unavailable</option>}
              {folders.map(({key,name,account,create}) => <option key={key} value={key}>
                {create && 'Create '}{name} · {account.label}{account.provider !== 'apollo' && ' (' + providerNames[account.provider] + ')'}
              </option>)}
            </select>
          </label>
          {folder && <>
            <label className="field">Max credits per run<input required type="number" min={(autoReveal && auto) || billed ? 1 : 0} max={1000000} value={limit} onChange={e => { setLimit(Number(e.target.value)); setApproved(false); }} /></label>
            {provider !== 'hunter' && <>
            <label className="field">Backup contacts per company<input required name="backups" min="0" max="100" type="number" defaultValue={draft?.backup_per_brand ?? 1} /></label>
            {conn && provider==='apollo' && !!d.settings.phoneEnabled && <small className="full">A manual phone reveal needs at least 9 credits left in the run.</small>}
            {autoReveal && <label className="check full"><input type="checkbox" checked={auto} disabled={!allowSpend}
              onChange={e => setAuto(e.target.checked)} /> Automatically reveal eligible work emails</label>}
            {autoReveal && auto && <label className="field">Minimum score<input required type="number" min="0" max="100" name="score" defaultValue={draft?.auto_reveal_score ?? 70} /></label>}
            </>}
          </>}
        </div>
      </section>
      <section className="form-section">
        <div className="between"><h2>Schedule</h2><label className="check"><input type="checkbox" checked={scheduled} onChange={e => {setScheduled(e.target.checked);setApproved(false);}} /> Run automatically</label></div>
        <div className="field-grid" hidden={!scheduled}>
          {advanced ? <label className="field">Cron schedule<input name="cron" required defaultValue={draft?.schedule || '0 9 * * *'} /></label> :
            <label className="field">Daily at<input name="time" type="time" required defaultValue={draft && !draft.schedule.includes('/') && /^\d+ \d+ /.test(draft.schedule) ? toTime(draft.schedule) : '09:00'} /></label>}
          <label className="field">Time zone<input name="timezone" required defaultValue={draft?.timezone || String(s.timezone || 'Asia/Kolkata')} /></label>
          <label className="check full"><input type="checkbox" checked={advanced} onChange={e => setAdvanced(e.target.checked)} /> Use a custom five-field cron schedule</label>
        </div>
      </section>
    </details>
    {missingBalance && <div className="provider-notice">
      {providerNames[provider]} balance unavailable. {billed ? 'Paid searches are paused.' : 'Free searches can run if permitted. Email reveals are paused.'}
      {' '}<button type="button" className="text-btn" onClick={() => navigate('Connections')}>Check connection</button>
    </div>}
    {billed && !missingBalance && <div className="provider-notice">
      <label className="check"><input type="checkbox" disabled={!allowSpend} checked={approved && allowSpend}
        onChange={e => {setApproved(e.target.checked);setIssue('');}} />
        <span>Allow {providerNames[provider]} to spend up to one {demo && 'demo '}credit per domain on {scheduled ? 'each scheduled or manual run' : 'this search'}.</span>
      </label>
      <small>{provider === 'hunter' ? 'Hunter includes available emails.' : 'Email reveals may cost extra.'} The {limit}-credit limit covers the entire run.
        {!allowSpend && <> <button type="button" className="text-btn" onClick={() => navigate('Settings')}>Review spending in Settings</button></>}</small>
    </div>}
    {issue && <p className="error-text brief-error" role="alert">{issue}</p>}
    <footer className="quick-summary">
      <div>
        <span><Globe2 />{markets.toUpperCase()} &middot;
          <button type="button" className="text-btn provider-switch" onClick={() => {
            if (!folders.length && !folder) return openConnection(!!accounts.length);
            const details = folderPicker.current?.closest('details');
            if (details) details.open = true;
            folderPicker.current?.focus();
          }}>{conn ? providerNames[provider] + ' · ' + conn.label : folder ? 'Folder unavailable' :
            folders.length ? 'Companies only' : demo ? 'Connect provider' : 'Connect Apollo'} <ChevronDown /></button>
        </span>
        <small>{sourceSummary}
          {folder && !missingBalance && provider !== 'hunter' && (autoReveal && auto && allowSpend ? ' \u00b7 Auto-reveal up to ' + limit + ' credits' : ' \u00b7 Manual email reveals')}
          {scheduled && ' \u00b7 Recurring search'}</small>
      </div>
      <div className="quick-actions">
        <button className="btn" type="submit" value="save" disabled={pending || busy}><Bookmark />Save search</button>
        <button className="btn primary" type="submit" value="start" disabled={pending || busy}>{brand ? 'Find brands' : 'Find companies'}<ArrowRight /></button>
      </div>
    </footer>
  </form></div>;
}
