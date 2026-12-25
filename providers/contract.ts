import type {Contact} from '../lib/types'
export type Wallet={team:string|null,user:string|null,remaining:number|null,cycleEnd:string|null}
export type Lookup={people:Contact[],charge:number|null}
export type Reveal={contact:Contact|null,charge:number|null}

const personalDomains = new Set(['gmail.com','googlemail.com','hotmail.com','outlook.com','icloud.com',
  'proton.me','protonmail.com','live.com','aol.com','yandex.com','yahoo.com','yahoo.co.in','mail.com','me.com'])

// Adapters check provider-specific verification and the current employer first.
export function workEmail(domain:string,raw:unknown):string|null {
  if (typeof raw !== 'string' || personalDomains.has(domain.toLowerCase())) return null
  const address = raw.trim()
  if (address.length > 254 || !/^[^\s@,;<>*]+@[a-z0-9.-]+$/i.test(address)) return null
  return address.split('@')[1].toLowerCase() === domain.toLowerCase() ? address : null
}
