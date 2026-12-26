import { apollo, currentEmployer } from './apollo'
import { credits, ProviderError, record, records, text, type Json } from './http'
import { domainOf } from './web'

function validRequestId(id: unknown): id is string {
  // Apollo issues signed 64-bit IDs. A JSON number may already have lost precision.
  if (typeof id !== 'string' || !/^-?\d{1,19}$/.test(id)) return false
  const value = BigInt(id)
  return BigInt.asIntN(64,value) === value
}

export async function startPhone(key:string, personId:string, domain:string) {
  const employer = domainOf(domain)
  if (!employer || !text(personId) || personId.startsWith('demo.')) throw new ProviderError('invalid_config')
  const response = await apollo(key,'people/match','POST',new URLSearchParams({
    id:personId, domain:employer, reveal_phone_number:'true', poll_only:'true',
    reveal_personal_emails:'false', run_waterfall_email:'false', run_waterfall_phone:'false',
  }))
  const charge = credits(response.credits_used)
  const person = record(response.person)
  const weakMatch = [response.match_confidence,person.match_confidence].some(c => ['low','none'].includes(text(c).toLowerCase()))
  if (person.id !== personId || weakMatch || !currentEmployer(person,employer) ||
      record(response.phone_enrichment).status !== 'pending') return {requestId:null,charge}

  // phone_enrichment.request_id is an internal job ID, unusable for polling.
  if (!validRequestId(response.request_id_str)) throw new ProviderError('uncertain')
  return {requestId:response.request_id_str,charge}
}

function directNumber(entry:Json) {
  if (entry.status_cd !== 'valid_number' || entry.confidence_cd === 'low') return null
  if (entry.dnc_status_cd && entry.dnc_status_cd !== 'not_found') return null
  // Apollo also labels trusted contact direct dials as "other".
  const type = text(entry.type_cd)
  if (!['mobile','direct','direct_dial'].includes(type) &&
      !(type === 'other' && entry.direct_dial_source_cd === 'contact_trusted')) return null
  const number = text(entry.sanitized_number)
  return /^\+[1-9]\d{7,14}$/.test(number) ? number : null
}

type PhoneResult = { pending:boolean; phone:string|null; charge:number|null; retryAfter?:number }

// Only poll the ID stored for this person after startPhone confirmed the employer.
// Apollo's asynchronous payload contains person IDs but no employer domain.
export async function pollPhone(key:string, requestId:string, personId:string):Promise<PhoneResult> {
  if (!validRequestId(requestId) || !text(personId) || personId.startsWith('demo.')) throw new ProviderError('invalid_config')
  let pending:PhoneResult | undefined
  const response = await apollo(key,'webhook_result/'+requestId,'GET',undefined,{
    onStatus(status,body) {
      const error = record(body.error_details)
      if (status === 404 && error.code === 'WEBHOOK_RESULT.NOT_FOUND.RESULT_PENDING') {
        pending = {pending:true,phone:null,charge:null}
        const delay = records(error.suggestions).map(s => credits(s.retry_after_seconds)).find(Boolean)
        if (delay) pending.retryAfter = delay
        return {}
      }
      if (status === 404 || status === 410) throw new ProviderError('invalid_response')
    },
  })
  if (pending) return pending
  const result = record(response.webhook_result)
  if (response.request_id !== requestId || response.request_type !== 'phone' ||
      result.status !== 'success' || !Array.isArray(result.people)) throw new ProviderError('invalid_response')

  // This is Apollo's reported phone credit usage, not the overall enrichment cost.
  const charge = credits(result.credits_consumed)
  const person = records(result.people).find(p => p.id === personId && p.status === 'success')
  for (const entry of records(person?.phone_numbers)) {
    const phone = directNumber(entry)
    if (phone) return {pending:false,phone,charge}
  }
  return {pending:false,phone:null,charge}
}
