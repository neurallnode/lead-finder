import { createContext, useContext } from 'react';
import type { Campaign, Dashboard, Run } from '../lib/types';
import { pretty } from './common';

export type Session = { csrf: string; mode: 'demo' | 'live' };
export const pages = ['Overview','Discover','Companies','Contacts','Connections','Folders','Automation','Usage','History','Exports','Settings'] as const;
export type Page = typeof pages[number];

export type Actions = {
  session: Session; data: Dashboard; demo: boolean; pending: boolean;
  navigate: (page: Page) => void;
  post: <T = unknown>(path: string, payload?: unknown, success?: string) => Promise<T | undefined>;
  edit: (campaign?: Campaign) => void;
  openRun: (id: string) => void;
  openCompany: (id: string) => void;
  exportRun: (id?: string) => void;
  openConnection: (folder?: boolean) => void;
  refresh: () => Promise<void>;
};
export const AppContext = createContext<Actions | null>(null);
export function useApp() { return useContext(AppContext)!; }

export const inProgress = (r: Run) => r.status === 'running' || r.status === 'queued';
export const runName = (d: Dashboard, r?: Run) => d.campaigns.find(c => c.id === r?.campaign_id)?.name || 'Search';
export const connectionFor = (d: Dashboard, c?: Campaign) =>
  d.connections.find(v => v.id === d.folders.find(f => f.id === c?.folder_id)?.connection_id);

export class ApiError extends Error {
  constructor(public status: number, code: string) {
    super(pretty(code || 'The request failed. Try again.'));
  }
}

export async function request<T>(path: string, session?: Session, payload?: unknown, key?: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/v1/' + path, {
    signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    ...(session && {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': session.csrf,
        'Idempotency-Key': key || crypto.randomUUID(),
      },
      body: JSON.stringify(payload ?? {}),
    }),
  });
  const result = response.status === 204 ? {} : await response.json().catch(() => null);
  if (!response.ok || !result) throw new ApiError(response.status, result?.code);
  return result;
}
