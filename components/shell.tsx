import { useState, type ReactNode } from 'react';
import {
  Bell, Building2, CalendarClock, Check, ChevronRight, Compass, Download,
  FolderOpen, History, LayoutDashboard, Menu, Moon, PanelLeft, Plug, Settings2, Sun,
  UsersRound, X, ChartNoAxesCombined,
} from 'lucide-react';
import { CreditBalance } from './providers';
import { inProgress, useApp, type Page } from './session';
import { Dialog, Empty, Logo, dateLabel, initials, pretty } from './common';

const navigation = {
  Prospecting: { Overview: LayoutDashboard, Discover: Compass, Companies: Building2, Contacts: UsersRound },
  Organize: { Folders: FolderOpen, Automation: CalendarClock, History, Exports: Download },
  Workspace: { Connections: Plug, Usage: ChartNoAxesCombined, Settings: Settings2 },
};

export function Shell({ children, page, toggle, dark, alerts }: {
  children: ReactNode; page: Page; dark: boolean; toggle: () => void; alerts: () => void;
}) {
  const { data: d, demo, navigate } = useApp();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const group = Object.entries(navigation).find(([, items]) => page in items)?.[0];
  const unread = d.notifications.some(n => !n.read);
  const running = d.runs.filter(inProgress).length;
  const name = String(d.settings.name || (demo ? 'Demo workspace' : 'My workspace'));
  const go = (to: Page) => { setOpen(false); navigate(to); };
  return <div className={['shell', open ? 'open' : '', collapsed ? 'collapsed' : ''].join(' ')}
    onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
    <a href="#main" className="skip" onClick={e => {e.preventDefault(); document.getElementById('main')?.focus();}}>Skip to content</a>
    {open && <button className="mobile-shade" aria-label="Dismiss menu" onClick={() => setOpen(false)} />}
    <aside className="sidebar" aria-label="Lead Finder">
      <div className="brand-row"><a href="#overview" aria-label="Lead Finder home" onClick={() => setOpen(false)}><Logo /></a><button onClick={() => setOpen(false)} className="icon-btn mobile" aria-label="Close menu"><X /></button></div>
      <nav className="side-links" aria-label="Main">
        {Object.entries(navigation).map(([group, entries]) => <div key={group}>
          <div className="group">{group}</div>
          {Object.entries(entries).map(([item, Icon]) =>
            <a key={item} href={'#' + item.toLowerCase()} aria-current={page === item ? 'page' : undefined}
              aria-label={item} title={item} onClick={() => setOpen(false)}>
              <Icon /><span>{item}</span>
              {item === 'Automation' && running > 0 && <b>{running}</b>}
            </a>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="identity">
          <button className="user" onClick={() => go('Settings')} title="Profile settings">
            <span className="avatar">{initials(name)}</span>
            <span><strong>{name}</strong><small>On this device</small></span>
          </button>
        </div>
      </div>
    </aside>
    <div className="content">
      <header className="topbar">
        <div className="crumb">
          <button className="icon-btn desktop" aria-label="Toggle sidebar" onClick={() => setCollapsed(!collapsed)}><PanelLeft /></button>
          <button className="icon-btn mobile" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Menu /></button>
          <span className="desktop">{group}</span><ChevronRight className="desktop" /><strong>{page}</strong>
        </div>
        <div className="tools">
          <CreditBalance />
          <span className={'mode ' + (demo ? 'demo' : '')}><i className="dot" />{demo ? 'Demo data' : 'Live mode'}</span>
          <button className="icon-btn" onClick={toggle} title={dark ? 'Light mode' : 'Dark mode'} aria-label={dark ? 'Light mode' : 'Dark mode'}>
            {dark ? <Sun /> : <Moon />}
          </button>
          <button className="icon-btn" title="Notifications" aria-label={unread ? 'Unread notifications' : 'Notifications'} onClick={alerts}>
            <Bell />{unread && <i className="unread" />}
          </button>
        </div>
      </header>
      <main data-page={page} className="workspace" tabIndex={-1} id="main">{children}</main>
    </div>
  </div>;
}

export function Notifications({ close }: { close: () => void }) {
  const { data, post, pending } = useApp();
  return <Dialog title="Notifications" close={close} drawer>
    {data.notifications.length ? data.notifications.map(n => <div className="entry" key={n.id}>
      <div>
        <h3>{!n.read && <i className="dot" />} {pretty(n.event)}</h3>
        <p>{dateLabel(n.created_at)}{n.pending ? ' · ' + n.pending + ' pending' : ''}</p>
      </div>
      {!n.read && <button className="btn small" disabled={pending} onClick={() => post('notifications/' + n.id + '/read')}>
        <Check /> Mark as read
      </button>}
    </div>) : <Empty title="You're all caught up" text="Credit and connection updates will appear here." />}
  </Dialog>;
}
