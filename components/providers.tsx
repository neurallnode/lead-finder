import { useState } from 'react';
import { ArrowUpRight, ChevronDown, Coins } from 'lucide-react';
import { creditSummary, providerNames } from '../lib/sources';
import type { Provider } from '../lib/types';
import { Dialog } from './common';
import { useApp } from './session';

export function ProviderMark({ provider }: {provider: Provider}) {
  return <span aria-hidden="true" className={'provider-mark provider-' + provider}>{providerNames[provider][0]}</span>;
}

export function CreditBalance() {
  const { data, demo, navigate } = useApp();
  const [open, setOpen] = useState(false);
  const { total, unknown, rows } = creditSummary(data.connections);
  const anyKnown = rows.some(r => r.available !== null);
  const formatted = !anyKnown && unknown ? 'Unknown' : total.toLocaleString('en-US') + (unknown ? '+' : '');
  const go = (page:'Connections'|'Usage') => { setOpen(false); navigate(page); };
  return <>
    <button type="button" className="balance total-credits" aria-haspopup="dialog" onClick={() => setOpen(true)}
      title={unknown ? 'Some credit balances are unavailable' : 'View credits by provider'}>
      <Coins /><span>Total credits</span><strong>{formatted}</strong><ChevronDown />
    </button>
    {open && <Dialog title="Credit breakdown" close={()=>setOpen(false)}>
      <div className="credit-breakdown">
        <div className="credit-total">
          <span>{demo ? 'Total demo credits' : 'Total credits'}</span>
          <strong>{formatted}</strong>
        </div>
        {rows.map(({provider, available, unknown: missing}) => <div className="provider-balance" key={provider}>
          <ProviderMark provider={provider} />
          <div><strong>{providerNames[provider]}</strong>
            {missing > 0 && <small>{missing} {missing === 1 ? 'balance' : 'balances'} unavailable</small>}
          </div>
          <b>{available === null ? 'Unknown' : available.toLocaleString('en-US') + (missing ? '+' : '')}</b>
        </div>)}
        {!rows.length && <p>Connect an account to see its balance here.</p>}
        <p>Shared balances count once. Each provider sets its own rates and credits can only be used with that provider.
          {!!unknown && ' Balances that are unavailable or out of date stay out of the total.'}</p>
        <div className="between">
          <button className="text-btn" onClick={()=>go('Usage')}>View usage <ArrowUpRight /></button>
          <button className="btn primary" onClick={()=>go('Connections')}>Manage connections</button>
        </div>
      </div>
    </Dialog>}
  </>;
}
