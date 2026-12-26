import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, Copy, SearchX, X } from 'lucide-react';
import { providerNames, providers } from '../lib/sources';

export function Logo() {
  return <span className="logo"><i aria-hidden="true" />Lead Finder</span>;
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(v => v.slice(0, 1)).join('').toUpperCase() || '?';
}

export function dateLabel(value?: string | null, full = true) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    ...(full && { hour: '2-digit', minute: '2-digit' }),
  });
}

const labels: Record<string, string> = {
  ...Object.fromEntries(providers.flatMap(provider => {
    const name = providerNames[provider];
    return [
      [provider + '_key_rejected', provider === 'snov'
        ? 'Snov.io could not authenticate this pair. Copy the API User ID and API Secret from the same account.'
        : name + ' could not authenticate this key. Copy the full API key from ' + name + ' and try again.'],
      [provider + '_access_denied', name + ' denied API access. Check the permissions and your workspace plan.'],
      [provider + '_check_unavailable', 'Could not complete the ' + name + ' account check. Try again shortly.'],
      [provider + '_rate_limit', name + ' is limiting requests. Wait before trying again.'],
    ];
  })),
  disconnect_existing_provider_before_replacing_key: 'Disconnect the existing account before replacing its credentials. This prevents counting a shared balance twice.',
  paid_sponsorship: 'Paid sponsorship', paid: 'Paid sponsorship', ad_only: 'Ad only',
  affiliate_only: 'Affiliate only', verified_work: 'Verified', no_work_email: 'No work email',
  no_match: 'No matching contact', needs_connection: 'Connect account', waiting_credit: 'Waiting for credits',
  companies_only: 'Company only', apollo_required: 'Select an Apollo folder for contact discovery.',
  company_domain_required: 'Could not confirm a company website. Enter its domain in Discover.',
  company_limit: 'Check up to 12 companies at a time without a search provider.',
  search_access_needed: 'Search access needed',
  apollo_search_denied: 'Apollo is connected, but People Search was denied. Check whether your key and plan allow api/v1/mixed_people/api_search.',
  mcp_access_denied: 'Apollo denied MCP access. Reconnect with the same Apollo account to retry this profile search.',
  mcp_setup_failed: 'Could not start Apollo MCP sign-in. Please try again.',
  google_setup_required: 'Automatic company discovery needs DataForSEO. For a direct search, enter company domains under Custom goal.',
  unknown_charge: 'Charge under review', needs_review: 'Needs review', ready: 'Ready',
  all_credits_exhausted: 'All connected accounts are out of credits. Your pending lookups are saved.',
  brand: 'Brand deals', jobs: 'Job search', custom: 'Custom goal', run_cap: 'Run budget reached',
  unknown: 'Unconfirmed', no_result_in_covered_scope: 'No ads found in the covered region',
};

export function pretty(value?: string | null): string {
  if (!value) return '—';
  return labels[value] ?? (value[0].toUpperCase() + value.slice(1).replaceAll('_', ' '));
}

export function Badge({ value, children }: { value: string; children?: ReactNode }) {
  return <span className={'badge ' + value}>{children ?? pretty(value)}</span>;
}

export function SectionHead({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="actions">{children}</div>}
  </div>;
}

export function Empty({ title, text, action, button }: { title: string; text?: string; action?: () => void; button?: string }) {
  return <div className="empty">
    <span className="big-icon"><SearchX /></span><h3>{title}</h3>
    {text && <p>{text}</p>}
    {button && <button className="btn" onClick={action}>{button} <ArrowRight /></button>}
  </div>;
}

export function CopyButton({ text, label='Copy email' }: { text: string; label?: string }) {
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(''), 2400);
      return () => clearTimeout(timer);
    }
  }, [status]);
  return <button className="icon-btn copy" title={label} aria-label={label} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setStatus('Copied'); }
    catch { setStatus('Select text to copy'); }
  }}>
    {status === 'Copied' ? <Check /> : <Copy />}{status && <small role="status">{status}</small>}
  </button>;
}

export function Pick({ label, value, onChange, options, className = '' }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string][]; className?: string;
}) {
  return <span className={'select ' + className}>
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select><ChevronDown aria-hidden="true" />
  </span>;
}

export function Dialog({ title, close, children, drawer = false }: {
  title: string; close: () => void; children: ReactNode; drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { el.close(); document.body.style.overflow = overflow; };
  }, []);
  return <dialog className={drawer ? 'drawer' : ''} ref={ref} aria-label={title} onCancel={e => {
    e.preventDefault(); close();
  }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="dialog-body">
      <header><h2>{title}</h2><button className="icon-btn" aria-label="Close" onClick={close}><X /></button></header>
      {children}
    </div>
  </dialog>;
}

export function Score({ value }: { value: number }) {
  const color = value >= 70 ? 'good' : value >= 45 ? 'mid' : '';
  return <span className={'score ' + color} aria-label={value + ' out of 100'}>
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="3" opacity=".15" />
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
        strokeDasharray={value + ' 100'} pathLength="100" transform="rotate(-90 10 10)" />
    </svg>{value}
  </span>;
}

// Local artwork for the fictional demo companies. No external favicon requests.
const glyphs: Record<string, ReactNode> = {
  stackmint: <path d="M12 1 23 7 12 13 1 7Zm-8 9 8 4.4 8-4.4 3 1.7-11 6-11-6Zm0 5 8 4.4 8-4.4 3 1.7-11 6-11-6Z" />,
  framebird: <path d="M2 3h11l-3.6 6H7v9L2 22Zm13 0h7L11 20v-9Z" />,
  quietdesk: <g><circle fill="none" stroke="currentColor" strokeWidth="4" cx="11" cy="11" r="8.5" /><path d="m10 12 9-1 4 10h-6Z" /></g>,
  motionbay: <path d="m0 19 8-14h5L5 19Zm7 0 8-14h5l-8 14Zm7 0 6-10 4 10Z" />,
  cutroom: <path d="M1 4h19v4H8l5 4-5 4h12v4H1l8-8Zm22 6-6 4-3-2 3-2Z" />,
  dayboard: <g>{[0,45,90,135].map(n => <rect x="10" y="1" width="4" height="22" rx="2" transform={'rotate(' + n + ' 12 12)'} key={n} />)}</g>,
  briefwell: <path d="M4 2h11a5.5 5.5 0 1 1 0 11H9Zm5 13h7a3.5 3.5 0 1 1 0 7H4Z" />,
  clipnest: <path d="M2 4h7v16H2Zm9 0 12 8-12 8Z" />,
  dubhouse: <g>{[8,15,22,12,8].map((n,i) => <rect x={i*4.5+1.5} y={12-n/2} width="3" height={n} rx="1.5" key={i} />)}</g>,
};

export function Mark({ name, domain }: { name: string; domain: string }) {
  let seed = 0;
  for (const c of domain) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const key = domain.split('.')[0];
  const glyph = domain.endsWith('.example') && Object.hasOwn(glyphs,key) && glyphs[key];
  return <span className={'mark hue-' + (seed % 10)} aria-hidden="true">
    {glyph ? <svg className="glyph" viewBox="0 0 24 24">{glyph}</svg> : initials(name)}
  </span>;
}
