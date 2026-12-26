'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw, X } from 'lucide-react';
import type { Campaign, Dashboard } from '../lib/types';
import { ApiError, AppContext, inProgress, pages, request, type Actions, type Page, type Session } from '../components/session';
import { Logo } from '../components/common';
import { Shell, Notifications } from '../components/shell';
import { Results, CompanyDrawer } from '../components/results';
import { Discover } from '../components/discover';
import { Connections, ConnectionDialog, Settings } from '../components/setup';
import { Automation, ExportDialog, Exports, History, Usage } from '../components/work';

type Toast = { text: string; error: boolean };
type Overlay = { kind: 'company' | 'export' | 'folder' | 'connection' | 'alerts'; id?: string };

function message(e: unknown) {
  return e instanceof ApiError ? e.message : 'Cannot reach the local app. Check that Lead Finder is running and try again.';
}

function ToastMessage({ toast, dismiss }: { toast: Toast; dismiss: () => void }) {
  const parent = document.querySelector('dialog[open]') ?? document.body;
  return createPortal(<div className={'toast' + (toast.error ? ' failure' : '')} role={toast.error ? 'alert' : 'status'}>
    {toast.error ? <AlertCircle /> : <CheckCircle2 />}{toast.text}
    <button className="icon-btn" onClick={dismiss} aria-label="Dismiss"><X /></button>
  </div>, parent);
}

export default function App() {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState('');
  const [dark, setDark] = useState(false);
  const initialized = useRef(false);
  const toggle = (enabled: boolean) => {
    setDark(enabled);
    document.documentElement.dataset.theme = enabled ? 'dark' : 'light';
    localStorage.setItem('lf-theme', enabled ? 'dark' : 'light');
  };
  const openWorkspace = useCallback(async () => {
    setError('');
    try { setSession(await request<Session>('session')); }
    catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    toggle(localStorage.getItem('lf-theme') === 'dark');
    void openWorkspace();
  }, [openWorkspace]);
  if (!session) return <div className="loading"><Logo />{error ? <>
    <p role="alert">{error}</p><button className="btn" onClick={() => openWorkspace()}><RefreshCw /> Retry</button>
  </> : <LoaderCircle className="spin" />}</div>;
  return <Workspace session={session} reload={() => { setSession(undefined); void openWorkspace(); }}
    dark={dark} toggle={() => toggle(!dark)} />;
}

function Workspace({ session, reload, dark, toggle }: {
  session: Session; reload: () => void; dark: boolean; toggle: () => void;
}) {
  const [data, setData] = useState<Dashboard>();
  const [page, setPage] = useState<Page>('Overview');
  const [overlay, setOverlay] = useState<Overlay>();
  const [draft, setDraft] = useState<Campaign>();
  const [run, setRun] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<Toast>();
  const [expired, setExpired] = useState(false);
  const sequence = useRef(0);
  const postLock = useRef(false);
  const lastAttempt = useRef<{ hash: string; key: string } | undefined>(undefined);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), toast.error ? 9000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function sync() {
      const hash = location.hash.slice(1) || new URLSearchParams(location.search).get('page');
      const target = pages.find(v => v.toLowerCase() === hash) ?? 'Overview';
      setPage(target);
      setOverlay(undefined);
      if (target !== 'Discover') setDraft(undefined);
      if (target !== 'Companies') setRun('');
      document.title = target + ' · Lead Finder';
      window.scrollTo(0, 0);
    }
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const next = await request<Dashboard>('dashboard');
      if (id === sequence.current) {
        setData(next);
        setError('');
        const url = new URL(location.href);
        const mcp = url.searchParams.get('mcp');
        if (mcp) {
          url.searchParams.delete('mcp');
          history.replaceState(history.state,'',url);
          if (mcp === 'connected' && next.connections.some(c=>c.mcp_connected)) {
            setToast({text:'Apollo MCP connected for People Search.',error:false});
          } else if (mcp === 'cancelled') {
            setToast({text:'Apollo sign-in cancelled.',error:false});
          } else if (mcp === 'expired' || mcp === 'failed' || mcp === 'connected') {
            setToast({text:mcp === 'expired' ? 'Apollo sign-in expired. Connect Apollo MCP again.' :
              'Could not connect Apollo MCP. Check your account and try again.',error:true});
          }
        }
      }
    } catch (e) {
      if (id !== sequence.current) return;
      if (e instanceof ApiError && e.status === 401) setExpired(true);
      else setError(message(e));
    }
  }, []);
  useEffect(() => { if (expired) reload(); }, [expired, reload]);
  const active = data?.runs.find(inProgress)?.id;
  useEffect(() => {
    let stream: EventSource | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const poll = () => { if (!document.hidden) void refresh(); };
    if (active) {
      stream = new EventSource('/v1/runs/' + active + '/events');
      stream.addEventListener('progress', () => {
        clearTimeout(debounce);
        debounce = setTimeout(poll, 150);
      });
      stream.onerror = () => stream?.close();
    }
    const interval = setInterval(poll, active ? 1800 : 15000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      document.removeEventListener('visibilitychange', poll);
      clearTimeout(debounce);
      clearInterval(interval);
      stream?.close();
    };
  }, [active, refresh]);
  useEffect(() => { void refresh(); }, [refresh]);

  const post: Actions['post'] = async function <T,>(path: string, body?: unknown, success?: string) {
    if (postLock.current) return;
    setPending(true);
    postLock.current = true;
    setToast(undefined);
    const hash = path + JSON.stringify(body ?? {});
    const key = lastAttempt.current?.hash === hash ? lastAttempt.current.key : crypto.randomUUID();
    lastAttempt.current = { hash, key };
    try {
      const result = await request<T>(path, session, body, key);
      lastAttempt.current = undefined;
      await refresh();
      if (success) setToast({ text: success, error: false });
      return result;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setExpired(true);
      else setToast({ text: message(e), error: true });
    } finally {
      postLock.current = false;
      setPending(false);
    }
  };

  if (!data) return <div className="loading"><Logo />{error ? <>
    <p role="alert">{error}</p><button className="btn" onClick={refresh}><RefreshCw /> Retry</button>
  </> : <LoaderCircle className="spin" />}</div>;

  const close = () => setOverlay(undefined);
  const navigate = (to: Page) => {
    close();
    location.hash = to.toLowerCase();
    if (to === page) window.scrollTo(0, 0);
  };
  const actions: Actions = {
    data, session, demo: session.mode === 'demo', pending, navigate, post,
    refresh,
    edit: c => { setDraft(c); navigate('Discover'); },
    openRun: id => { setRun(id); navigate('Companies'); },
    exportRun: id => setOverlay({ kind: 'export', id }),
    openCompany: id => setOverlay({ kind: 'company', id }),
    openConnection: folder => setOverlay({ kind: folder ? 'folder' : 'connection' }),
  };
  return <AppContext.Provider value={actions}>
    <Shell page={page} dark={dark} toggle={toggle} alerts={() => setOverlay({ kind: 'alerts' })}>
      {error && <div className="notice warn" role="alert">{error} <button className="text-btn" onClick={refresh}>Retry</button></div>}
      {page === 'Discover' && <Discover key={draft?.id} draft={draft} />}
      {(page === 'Companies' || page === 'Contacts' || page === 'Overview') &&
        <Results key={page} page={page} run={run} selectRun={setRun} />}
      {(page === 'Connections' || page === 'Folders') && <Connections folders={page === 'Folders'} />}
      {page === 'Automation' && <Automation />}
      {page === 'History' && <History />}
      {page === 'Exports' && <Exports />}
      {page === 'Usage' && <Usage />}
      {page === 'Settings' && <Settings />}
    </Shell>
    {overlay?.kind === 'company' && <CompanyDrawer id={overlay.id!} close={close} />}
    {overlay?.kind === 'export' && <ExportDialog id={overlay.id} close={close} />}
    {overlay?.kind === 'alerts' && <Notifications close={close} />}
    {(overlay?.kind === 'connection' || overlay?.kind === 'folder') &&
      <ConnectionDialog folder={overlay.kind === 'folder'} close={close} />}
    {toast && <ToastMessage toast={toast} dismiss={() => setToast(undefined)} />}
  </AppContext.Provider>;
}
