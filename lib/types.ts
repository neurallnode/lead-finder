export type Provider = 'apollo' | 'hunter' | 'prospeo' | 'snov' | 'getprospect'
export type Goal = 'brand' | 'jobs' | 'custom'
export type Campaign = {
  id: string; name: string; goal: Goal; folder_id: string | null
  industry: string; companies: string[]; roles: string[]; description: string
  topics: string[]; markets: string[]; languages: string[]
  allow_global_eligible: boolean; platform: string; deal: string
  schedule: string; timezone: string; scheduled: boolean
  contact_source: Provider; allow_paid_search?: boolean; daily_brand_target: number; auto_reveal_score: number
  primary_per_brand: number; backup_per_brand: number; auto_reveal: boolean
  max_credits_per_run: number; on_zero_credits: 'wait'
}
export type Contact = {
  phone?:string|null; phone_status?:string|null
  apollo_person_id: string; source:Provider; name: string|null; job_title: string|null
  work_email: string|null; email_status: string|null; observed_at?: string|null
  rank?: number; status?: string
}
export type Lead = {
  domain: string; brand:string; business_summary: string|null; deal:string; market:string|null
  meta_coverage:'observed'|'unknown'|'no_result_in_covered_scope'
  score: number; score_breakdown: Record<string,number>
  evidence: {source:'meta'|'google'|'website'; url:string; observed_at:string; signal:string; market?:string|null; event_date?:string|null}[]
  eligible:boolean; industry:string; needs_review?:boolean
}
export type DiscoveryContext = {
  saveCost?:(id:string,cost:number,status:number)=>Promise<void>
  demo:boolean; metaToken?:string; googleAuth?:string; reserveQuery:()=>Promise<boolean>
  saveTask:(query:string,id:string)=>Promise<void>; tasks:Record<string,string>
}
export type Opportunity = Lead & {id:string; run_id:string; contact_status:string; contacts:Contact[]}
export type Connection = {
  mcp_connected?:boolean
  provider:Provider; pool_id:string; pool_available:number|null;
  id:string; label:string; status:string; available:number|null; checked_at:string|null
  owner_label:string; team_hint:string; next_check_at:string|null; cycle_end:string|null
}
export type Folder = {id:string; name:string; connection_id:string}
export type Progress = {stage:string; brands:number; contacts:number; pending:number}
export type Run = {
  id:string; campaign_id:string; status:string; progress:Progress; blocker:string|null
  next_check_at:string|null; credits_held:number; credits_spent:number; created_at:string
}
export type Notice = {id:string;event:string;created_at:string;read:boolean;pending?:number}
export type ExportFile = {id:string;status:string;format:'csv'|'xlsx';run_id:string;status_url:string;download_url?:string;expires_at?:string|null}
export type Dashboard = {
  connections:Connection[]; folders:Folder[]; campaigns:Campaign[]; runs:Run[]
  opportunities:Opportunity[]; notifications:Notice[]; exports:ExportFile[]
  settings:Record<string,unknown>
}
