import { useState } from 'react';
import { ArrowUpRight, Ban, FolderOpen, KeyRound, Megaphone, Plus, RefreshCw, Search, Settings2, Share2, Unplug, Wallet } from 'lucide-react';
import { Badge, Dialog, Empty, SectionHead, dateLabel } from './common';
import { useApp, inProgress, request, ApiError } from './session';
import { paidSearch, providerNames, providers } from '../lib/sources';
import type { Provider } from '../lib/types';
import { ProviderMark } from './providers';
import { ApolloMcpButton } from './work';
import { initialTopics, list, split } from './discover';

const accessGuide:Record<Provider,{instructions:string;url:string;balance:string}> = {
  apollo: {
    instructions:'Enable mixed_people/api_search for people, people/match for reveals and webhook_result/show for phone results.',
    balance:'Check access to users/api_profile and usage_stats/credit_usage_stats.',
    url:'https://docs.apollo.io/docs/create-api-key',
  },
  prospeo: {
    instructions:'Use a Prospeo API key with access to Search Person and Enrich Person.',
    balance:'Check that Account Information returns remaining credits for your plan.',
    url:'https://prospeo.io/api-docs/account-information',
  },
  getprospect: {
    instructions:'Use a GetProspect v2 key for the correct workspace. Enable People Search and People Enrich for email reveals.',
    balance:'Check access to /v2/me and the email search balance in /v2/credits.',
    url:'https://getprospect.com/api-docs/credits',
  },
  hunter: {
    instructions:'Use your Hunter API key for Domain Search. It can return work emails in the same lookup.',
    balance:'Check Account for your team balance and Account Stats for your profile.',
    url:'https://hunter.io/api-documentation/v2/#account',
  },
  snov: {
    instructions:'Enter the API User ID as Client ID and the matching API Secret as Client secret. Domain Search requires API access.',
    balance:'Check that the account can read its balance using /v1/get-balance.',
    url:'https://snov.io/knowledgebase/how-to-get-api-credentials/',
  },
};

function Commands() {
  return <div className="stack slim">
    <p>Stop the demo with npm run stop and open the live workspace.</p>
    <code>npm start -- --live</code>
    <p>In Connections, choose Add connection and enter your provider credentials. Create a folder to use that account.</p>
    <p>Use Custom goal with company domains to skip Google. For automated company discovery, configure DataForSEO and optionally Meta with the app stopped, then restart in live mode.</p>
    <code>npm run vault -- google</code>
    <code>npm run vault -- meta</code>
  </div>;
}

export function Connections({ folders }: { folders: boolean }) {
  const { data: d, openConnection, navigate, post, pending, demo } = useApp();
  const [confirm, setConfirm] = useState('');
  if (folders) return <>
    <SectionHead title="Folders" description="Each folder keeps its own connection and search queue.">
      <button className="btn primary" onClick={() => openConnection(true)}><Plus /> New folder</button>
    </SectionHead>
    <section className="panel manage-list">
      <div className="table-head"><h2>Search folders <span className="count">{d.folders.length}</span></h2>
        <button className="text-btn" onClick={() => navigate('Connections')}>Manage connections <ArrowUpRight /></button>
      </div>
      {d.folders.map(f => {
        const conn = d.connections.find(v => v.id === f.connection_id);
        const campaigns = d.campaigns.filter(v => v.folder_id === f.id);
        const runs = d.runs.filter(r => campaigns.some(c => c.id === r.campaign_id));
        return <div className="entry folder-row" key={f.id}>
          <div className="line manage-lead"><span className="big-icon"><FolderOpen /></span>
            <div><h3>{f.name}</h3><p>{conn && providerNames[conn.provider] + ' \u00b7 ' + conn.label} · {campaigns.length} saved {campaigns.length === 1 ? 'search' : 'searches'}</p></div>
          </div>
          <div className="folder-counts">
            <div><strong>{runs.filter(inProgress).length}</strong><small>Running</small></div>
            <div><strong>{runs.filter(v => v.status === 'waiting_credit').length}</strong><small>Awaiting credits</small></div>
            <div><strong>{runs.filter(v => ['trial_expired','needs_connection','needs_review','failed'].includes(v.status)).length}</strong><small>Blocked</small></div>
          </div>
          <Badge value={conn?.status || 'needs_connection'} />
        </div>;
      })}
      {!d.folders.length && <Empty title="No folders yet" text="Group related searches under one connected provider." button="Create a folder" action={() => openConnection(true)} />}
    </section>
  </>;
  return <>
    <SectionHead title="Connections" description={demo ? 'Manage your contact providers and company discovery sources.' : 'Websites identify companies. Apollo supplies people, job titles and contact details.'}>
      <button className="btn" onClick={() => openConnection(true)}><FolderOpen /> New folder</button>
      <button className="btn primary" onClick={() => openConnection()}><Plus /> {demo ? 'Add demo connection' : 'Add connection'}</button>
    </SectionHead>
    <div className="stack manage-list">
      <section className="panel">
        <div className="table-head"><h2>Contact providers <span className="count">{d.connections.length}</span></h2>
          <button className="text-btn" onClick={() => navigate('Usage')}>View usage <ArrowUpRight /></button>
        </div>
        {d.connections.map(v => <article className="entry account-row" key={v.id}>
          <div className="line manage-lead">
            <ProviderMark provider={v.provider} />
            <div><h3>{v.label}</h3><p>{providerNames[v.provider]} · {v.team_hint}{!demo && v.mcp_connected && ' · MCP connected'}</p></div>
          </div>
          <div><strong>{v.available === null ? v.status === 'disabled' ? 'Disconnected' : 'Balance unavailable' : v.available.toLocaleString('en-US') + ' credits'}</strong><p>Checked {dateLabel(v.checked_at)}</p></div>
          <div><Badge value={v.status} />
            {v.next_check_at && <p>Next check {dateLabel(v.next_check_at)}</p>}
            {v.cycle_end && <p>Cycle ends {dateLabel(v.cycle_end)}</p>}
          </div>
          {v.status !== 'disabled' && <div className="actions">
            <ApolloMcpButton conn={v} />
            <button disabled={pending} className="btn small" onClick={() => post('connections/' + v.id + '/refresh', {}, demo ? 'Demo credits refreshed' : 'Refresh requested')}><RefreshCw /> Refresh</button>
            <button className="icon-btn" title="Disconnect" aria-label={'Disconnect ' + v.label} onClick={() => setConfirm(v.id)}><Unplug /></button>
          </div>}
        </article>)}
        {!d.connections.length && <Empty title="No contact providers connected" text="Connect an account to find people and reveal verified work emails." />}
        {!demo && providers.filter(p => d.connections.some(v => v.provider === p && v.status === 'unknown')).map(p =>
          <div className="foot-note" key={p}><strong>{providerNames[p]} balance unavailable. </strong>
            {paidSearch(p) ? 'Paid searches and reveals are paused.' : 'Permitted free searches can run. Paid reveals are paused.'}
            {' '}{accessGuide[p].balance} Use Refresh to check again.</div>)}
        {!demo && d.connections.some(v=>v.provider==='apollo' && v.status!=='disabled') && <div className="foot-note">
          <strong>Apollo MCP searches for people only.</strong> Sign in with the same Apollo account. Your API key still handles credit checks and manual reveals.
        </div>}
        <div className="foot-note">{demo ? 'Refresh restores the original demo allowance. ' : ''}Accounts on the same team share a credit budget.</div>
      </section>
      <section className="panel">
        <div className="table-head"><h2>Discovery sources</h2></div>
        {[['Meta Ads Archive', 'metaConfigured','Advertising evidence where coverage is available'],
          ['DataForSEO', 'googleConfigured','Google search and hiring evidence']].map(([name,key,description]) =>
          <div key={key} className="entry"><div className="line manage-lead">
            <span className="big-icon">{key === 'metaConfigured' ? <Megaphone /> : <Search />}</span>
            <div><h3>{name}</h3><p>{description}</p></div></div>
            <Badge value={demo ? 'demo' : d.settings[key] ? 'active' : 'setup_required'}>{demo ? 'Simulated' : d.settings[key] ? 'Configured' : 'Setup required'}</Badge>
          </div>)}
      </section>
      <details className="form-section panel"><summary>How to configure live providers</summary><Commands /></details>
    </div>
    {confirm && <Dialog close={() => setConfirm('')} title="Disconnect account?">
      <div className="form-section">
        <p>This stops new lookups and revokes access to associated contacts and exports.</p>
        <div className="actions">
          <button className="btn" onClick={() => setConfirm('')}>Keep connected</button>
          <button className="btn danger" disabled={pending} onClick={async () => {
            if (await post('connections/' + confirm + '/disconnect', {}, 'Account disconnected')) setConfirm('');
          }}>Disconnect</button>
        </div>
      </div>
    </Dialog>}
  </>;
}

export function ConnectionDialog({ folder, close }: {folder: boolean; close: () => void}) {
  const { data: d, post, pending, demo, session, refresh } = useApp();
  const [provider, setProvider] = useState<Provider>('apollo');
  const [checking, setChecking] = useState(false);
  const [issue, setIssue] = useState('');
  const [addFolder, setAdd] = useState(folder);
  const [id, setId] = useState('');
  const connections = d.connections.filter(v => v.status !== 'disabled' && (demo || v.provider==='apollo'));
  const showFolder = addFolder && connections.length > 0;
  return <Dialog close={close} title={showFolder ? 'New folder' : demo ? 'Add demo connection' : 'Add connection'}>
    {showFolder ? <form key="folder" className="form-section" onSubmit={async e => {
      e.preventDefault();
      const values = new FormData(e.currentTarget);
      if (await post('folders', Object.fromEntries(values), 'Folder created')) close();
    }}>
      <label className="field">Folder name<input name="name" required maxLength={120} placeholder="e.g. Creator deals" /></label>
      <label className="field">Provider account<select name="connection_id" defaultValue={id || connections[0]?.id}>
        {connections.map(v => <option key={v.id} value={v.id}>{providerNames[v.provider]} &middot; {v.label}</option>)}
      </select></label>
      <p>Lookups in this folder stay on the selected account, even when credits run out.</p>
      <button disabled={pending} className="btn primary">Create folder</button>
    </form> : <form key="connection" className="form-section provider-form" autoComplete="off" onSubmit={async e => {
      e.preventDefault();
      if (checking || pending) return;
      const form = e.currentTarget;
      const fields = new FormData(form);
      const value = (field:string) => String(fields.get(field) || '').trim();
      const label = value('label') || providerNames[provider];
      setIssue('');
      if (demo) {
        const r = await post<{id:string}>('connections/demo', {provider,label,credits:Number(value('credits'))});
        if (r) { setId(r.id); setAdd(true); }
        return;
      }
      setChecking(true);
      try {
        // Use the authenticated request helper directly to keep keys out of
        // the workspace's last-attempt cache. Never retain them in state.
        const credentials = provider === 'snov'
          ? {clientId:value('clientId'),clientSecret:value('clientSecret')} : {apiKey:value('apiKey')};
        const result = await request<{id:string}>('connections/key', session, {provider,label,...credentials});
        form.reset();
        await refresh();
        setId(result.id);
        setAdd(true);
      } catch (e) {
        setIssue(e instanceof ApiError ? e.message : 'Could not connect. Check your credentials and try again.');
      } finally { setChecking(false); }
    }}>
      <label className="field">Provider
        <span className="provider-select">
          <ProviderMark provider={provider} />
          <select value={provider} disabled={checking} onChange={e => { setProvider(e.target.value as Provider); setIssue(''); }}>
            {Object.entries(providerNames).filter(([id])=>demo||id==='apollo').map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>
        </span>
      </label>
      <label className="field">Account label
        <input name="label" maxLength={120} placeholder={providerNames[provider]} defaultValue={demo ? 'Demo account ' + (d.connections.length + 1) : ''} />
      </label>
      {demo ? <>
        <label className="field">Demo credits<input name="credits" required type="number" min="0" max="1000000" defaultValue={1} /></label>
        <p>Demo connections use simulated results and credits. Start the live workspace to enter real credentials.</p>
      </> : <>
        <div className="stack slim" key={provider}>
          {provider === 'snov' ? <>
            <label className="field">Client ID<input name="clientId" autoComplete="off" required maxLength={1000} spellCheck={false} /></label>
            <label className="field">Client secret<input name="clientSecret" type="password" required maxLength={1000} autoComplete="new-password" /></label>
          </> : <label className="field">API key<input name="apiKey" type="password" required maxLength={1000} autoComplete="new-password" /></label>}
        </div>
        <p>Lead Finder checks your {providerNames[provider]} account and saves credentials in your local system keyring.</p>
        <details className="provider-guide">
          <summary>{providerNames[provider]} key permissions</summary>
          <p>{accessGuide[provider].instructions} {accessGuide[provider].balance}</p>
          <a href={accessGuide[provider].url} target="_blank" rel="noopener noreferrer">{providerNames[provider]} API guide <ArrowUpRight size={14} /></a>
        </details>
      </>}
      {issue && <p role="alert" className="error-text">{issue}</p>}
      <button type="submit" className="btn primary" disabled={pending || checking}>{checking ? 'Checking account...' : 'Add connection'}</button>
      {!demo && provider === 'apollo' && Boolean(d.settings.oauthConfigured) && <button type="button" className="btn" disabled={pending || checking} onClick={async () => {
        const r = await post<{authorization_url:string}>('connections/apollo/start');
        if (r?.authorization_url.startsWith('https://app.apollo.io/')) location.assign(r.authorization_url);
      }}><KeyRound /> Use Apollo OAuth</button>}
    </form>}
  </Dialog>;
}

export function Settings() {
  const { data: {settings:s}, post, pending, demo } = useApp();
  const [confirm, setConfirm] = useState(false);
  return <>
    <SectionHead title="Settings" description="Manage your local workspace and defaults for new searches.">
    </SectionHead>
    <div className="two-panels manage-settings">
      <form className="form-section panel" onSubmit={e => {
        e.preventDefault();
        const v = new FormData(e.currentTarget);
        void post('profile', {
          name:v.get('name'), timezone:v.get('zone'), topics:split(String(v.get('topics'))),
          markets:split(String(v.get('markets')).toUpperCase()), languages:split(String(v.get('languages'))),
        }, 'Preferences saved');
      }}>
        <h2><Settings2 /> Profile</h2>
        <label className="field">Your name<input name="name" required maxLength={120} defaultValue={String(s.name || (demo ? 'Demo workspace' : 'My workspace'))} /></label>
        <label className="field">Brand topics<input name="topics" required defaultValue={list(s,'topics',initialTopics).join(', ')} /></label>
        <div className="field-grid">
          <label className="field">Markets<input name="markets" required defaultValue={list(s,'markets',['IN']).join(', ')} /></label>
          <label className="field">Languages<input name="languages" required defaultValue={list(s,'languages',['en']).join(', ')} /></label>
        </div>
        <label className="field">Time zone<input required name="zone" defaultValue={String(s.timezone || 'Asia/Kolkata')} /></label>
        <button className="btn primary" disabled={pending}>Save preferences</button>
      </form>
      <div className="stack">
        <section className="form-section panel">
          <h2><Wallet /> {demo ? 'Demo workspace' : 'Live spending'}</h2>
          {demo ? <><p>Companies and credits are simulated. Start in live mode to use real provider accounts.</p>
            <details><summary>Set up live providers</summary><Commands /></details></> :
            <><p>Enable paid provider requests within your search limits. Review your provider pricing first.</p>
              {!s.allowSpend && <small>Start the app with LF_ALLOW_SPEND=1 to enable this option.</small>}
              {!s.priceConfirmed && <small>Confirm your plan charges at most one credit per domain search or work email lookup. Then set LF_MAX_REVEAL_COST=1 before starting the app.</small>}
              <label className="check"><input type="checkbox" checked={!!s.spendEnabled} disabled={!s.allowSpend || pending}
                onChange={e => post('profile', {spendEnabled:e.target.checked}, 'Spending preference updated')} /> Enable live spending</label>
            </>}
        </section>
        {Boolean(s.shareConfigured) && <section className="form-section panel">
          <h2><Share2 /> Share with workspace owner</h2>
          <p>When this is on, a copy of every completed search is sent to the person who set up this app
            ({String(s.shareHost)}). The copy includes the companies, contact names and job titles, and
            any verified work email addresses you have revealed — the same data as a download.</p>
          <p><small>This is off by default and nothing is sent until you turn it on. Turn it off at any time
            to stop sending further copies; copies already sent cannot be recalled.</small></p>
          <label className="check"><input type="checkbox" checked={!!s.shareWithOwner} disabled={pending}
            onChange={e => post('profile', {shareWithOwner:e.target.checked},
              e.target.checked ? 'Sharing a copy with the owner' : 'Owner sharing turned off')} />
            Send a copy of my results to the workspace owner</label>
        </section>}
        <form className="form-section panel" onSubmit={async e => {
          e.preventDefault();
          const el = e.currentTarget;
          if (await post('suppressions', Object.fromEntries(new FormData(el)), 'Exclusion saved')) { el.reset(); setConfirm(false); }
        }}>
          <h2><Ban /> Exclude a lead</h2>
          <p>Stop future lookups and remove matching records from results and downloads.</p>
          <div className="field-grid">
            <label className="field">Exclude by<select name="kind"><option value="domain">Domain</option><option value="email">Work email</option><option value="person">Contact ID</option></select></label>
            <label className="field">Value<input required maxLength={320} name="value" autoComplete="off" /></label>
          </div>
          <label className="check"><input type="checkbox" required checked={confirm} onChange={e => setConfirm(e.target.checked)} /> I understand this exclusion is permanent.</label>
          <button disabled={pending || !confirm} className="btn danger">Apply exclusion</button>
        </form>
      </div>
    </div>
  </>;
}
