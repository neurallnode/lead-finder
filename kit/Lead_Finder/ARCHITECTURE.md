# Lead Finder | Codex implementation guide

Version 3.0 • 25 December 2026  
India-first Instagram Reels. All markets, thresholds, caps and schedules are configurable.

## 01. Lead Finder for AI brand deals

A creator signs in, describes their audience once and gets a ranked list of AI brands, evidence of their marketing activity and work emails sourced exclusively from Apollo.

> **A saved search for an Indian tech creator**  
> Find AI video, coding and productivity tools open to paid Instagram Reels for Indian audiences. Include global brands that work with Indian creators. Show the evidence, primary contact and available backups. Keep affiliate-only offers separate.

### What the creator sees

| View | What it answers | Example |
| --- | --- | --- |
| Opportunities | Which brands are worth pitching today? | A recent sponsored Reel features an AI tool for an Indian audience. |
| Contacts | Who handles the partnership? | Apollo shows the employee’s name, current role, work email if available and email status. |
| Evidence | What supports this match? | Source link, date checked, deal type and market. An ad alone leaves paid sponsorship unconfirmed. |
| Usage | How far will my credits go? | Available balance, held credits, confirmed spend, next check and leads waiting for a lookup. |

### One source for all contact details

Meta and Google identify active brands. The official website only helps explain the business and product. Names, job titles and work emails come exclusively from Apollo. Missing fields stay blank.

> **What switches automatically**  
> Connect any number of authorized folders. If one runs out of credits, the worker takes the next ready folder’s own job. The original request stays saved. Apollo prohibits using multiple self-serve accounts for one’s own use or to bypass credit limits.

Sources  
[Apollo terms](https://www.apollo.io/terms) · [Apollo API terms](https://www.apollo.io/terms/api) · [Partner OAuth](https://docs.apollo.io/docs/use-oauth-20-authorization-flow-to-access-apollo-user-information-partners) · [Apollo API access](https://docs.apollo.io/reference/apollo-api)

## 02. How a search runs

A Next.js web app and a background worker share a TypeScript codebase and PostgreSQL. Closing the tab does not interrupt a run.

```mermaid
flowchart TD
 A[Dashboard] --> B[API and scheduler] --> C[Durable queue]
 C --> D[Meta coverage check] --> E[Web discovery] --> F[Resolve and rank]
 F --> G[Folder and Apollo access]
 G -->|Needs connection| J[PostgreSQL results]
 G -->|Connected| H[Apollo People Search] --> I[Credits and Apollo enrichment] --> J
 J -->|Progress and results| A
```

### Deployment choices

| Component | Implementation |
| --- | --- |
| Web and sign-in | Use supported Next.js, Node.js LTS and Supabase Auth. Resolve workspace membership on the server. Issue a secure session cookie. |
| Scheduled work | Run a worker with durable PostgreSQL jobs, short claim transactions and expiring leases. Separate brand research from credit-consuming work. |
| Data and credentials | Managed PostgreSQL for records and credit reservations. A secret manager holds provider tokens. Workers receive secret references. |
| Model and rules | Use a small language model for unclear classifications and title synonyms. Code validates evidence and controls all billable calls. |

Only the Apollo worker can write contact fields. The model can suggest search terms. Its output cannot supply a person’s name, actual job title or email address.

Sources  
[Node.js](https://nodejs.org/en/about/previous-releases) · [Next.js](https://nextjs.org/support-policy) · [PostgreSQL](https://www.postgresql.org/support/versioning/) · [Queue locks](https://www.postgresql.org/docs/current/sql-select.html) · [OWASP tenants](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) · [OWASP secrets](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)

## 03. Where to find active brands

Check Meta first, then run web discovery even if the ad source fails. For India, a missing API result leaves advertising activity unknown.

| Source | Automated path | If coverage is missing |
| --- | --- | --- |
| Meta Ad Library | For supported commercial ads, query Ads Archive by terms, reached market and active status. Store the advertiser, ad ID, link and date where allowed. | Ordinary ads that never reached the EU fall outside this API. For India-only evidence, use a licensed feed with tested coverage or a manual Ad Library link. |
| Google results | Use a permitted Google results service such as DataForSEO. Set location and language. Extract evidence of campaigns. | Google Custom Search JSON API is closed to new customers. A creator can also supply domains or source links directly. |
| Brand website | Use product descriptions only to summarize what the company does. Discard incidental personal information. | If a summary is unavailable, leave it blank. Skip team, contact and application pages. Never use website emails. |
| Google Ads | Use the Ads Transparency Center as an optional second check on marketing activity. | Its standard API coverage is for ads served in the EEA. Keep country and source visible. |

### Generate queries from the creator profile

```
"AI video editor" "paid creators" India
"AI coding assistant" "sponsored videos" Instagram
"AI meeting notes" "paid partnership" Reels
"{brand}" "sponsored by" (Instagram OR YouTube)
```

Run topic searches for new brands and campaign searches for known advertisers. Keep marketing evidence separate from the business summary. Save only relevant campaign facts, source links and dates. Strip incidental contact details.

> **Cost control**  
> Start with 20 first-page queries per day across the whole pilot. Prioritize unresolved high-fit brands, cache permitted results and cap new searches. A separate ad feed can materially increase the cost.

Sources  
[Meta API](https://developers.facebook.com/docs/graph-api/reference/ads_archive) · [Ad Library](https://about.fb.com/news/2019/03/a-better-way-to-learn-about-ads/) · [Google Search](https://developers.google.com/custom-search/v1/overview?hl=en) · [Google Ads](https://support.google.com/adspolicy/answer/13733850?hl=en) · [DataForSEO API](https://docs.dataforseo.com/v3/serp/google/organic/live/advanced/)

## 04. Which brands deserve a pitch?

Match the advertiser to an Apollo company, then score the opportunity. Keep distinct programs separate, even when the same brand runs them.

### Proposed score out of 100

| Signal | Points | Rule |
| --- | --- | --- |
| Creator opportunity | 0 to 40 | 40 for repeated paid campaigns, 25 for one recent disclosed sponsorship, 10 for an unconfirmed creator campaign. Use the strongest signal. |
| Audience fit | 0 to 25 | 15 for a matching AI category and 10 for an explicit match to the creator’s format, such as Instagram Reels. |
| Market fit | 0 to 15 | 15 for explicit India eligibility, 8 for a worldwide program, 0 if unclear. Exclude an explicit geographic mismatch. |
| Active advertising | 0 to 10 | 10 for an active ad checked in the past 14 days in a relevant market. Keep unknown coverage distinct even when it earns zero points. |
| Freshness | 0 to 10 | 10 for a dated creator campaign or ad launched within 30 days. A recent search for an old campaign earns zero. |

> **Automatic lookup rule**  
> Search Apollo for matched advertisers. Prioritize automatic email reveals for scores of 70 or more with paid-work evidence and a market match. Keep other candidates available for review.

### Three example decisions

| Illustration | Marketing evidence | Action in Apollo |
| --- | --- | --- |
| AI video editor | A recent paid Reel targets India. The advertiser has an active campaign. | Rank current creator managers and reveal within budget. |
| AI coding tool | A current ad promotes a new feature. No paid creator work is confirmed. | Search relevant roles. Keep candidates for review before spending credits. |
| AI note taker | Search results show only referral commissions for this program. | Keep it out of the paid sponsorship queue. Save the brand for future campaigns. |

Sources  
[People Search](https://docs.apollo.io/reference/people-api-search) · [People Enrichment](https://docs.apollo.io/reference/people-enrichment)

## 05. Who owns the collaboration?

Use the product category and campaign to select search terms. Show only Apollo’s actual name, title and work email. Keep obfuscated names masked.

| Order | Roles to search | When to use them |
| --- | --- | --- |
| 1  Direct | Creator Partnerships Manager, Influencer Marketing Manager, Creator Marketing Lead | Start here for sponsored Reels. |
| 2  Adjacent | Brand Partnerships Manager, Head of Social Media, Integrated Marketing Lead | Expand if there is no direct owner. Exclude unrelated reseller and sales roles. |
| 3  Regional | India Marketing Lead, APAC Brand Lead, Regional Partnerships Manager | Promote a relevant market owner above a generic global marketer. |
| 4  Small team | Head of Growth, Head of Marketing, CMO or founder | Use for small companies when dedicated creator roles are absent. Do not default to the CEO. |

### Apollo request template

```
POST /api/v1/mixed_people/api_search
q_organization_domains_list[]=brand.example
person_titles[]=Creator Partnerships Manager
person_titles[]=Influencer Marketing Manager
contact_email_status[]=verified
include_similar_titles=false
page=1&per_page=25

POST /api/v1/people/match
id={selected_person_id}
reveal_personal_emails=false&reveal_phone_number=false
run_waterfall_email=false&run_waterfall_phone=false
```

Use query fields on api.apollo.io. Expand titles and paginate after exact matches. Search omits emails and can match former employers. Verify current employment before spending.

> **Who gets an email lookup?**  
> Check the work domain against brand and parent domains. Hold mismatches for review. Offer “Reveal all eligible” with a cost estimate and an explicit cap.

Sources  
[People Search](https://docs.apollo.io/reference/people-api-search) · [People Enrichment](https://docs.apollo.io/reference/people-enrichment) · [API pricing](https://docs.apollo.io/docs/api-pricing) · [Apollo OpenAPI](https://docs.apollo.io/openapi/apollo-rest-api.json)

## 06. What happens at zero credits?

Continue brand research and eligible Apollo searches. Save pending email lookups against the original Apollo connection. Resume after confirming available credits.

### Check real balances before reserving a credit

```
GET  /api/v1/users/api_profile?include_credit_usage=true
POST /api/v1/usage_stats/credit_usage_stats

available = max(0, min(team_net, user_net, run_net, period_net)
                   - safety_buffer)
```

Use credit_usage_stats.lead_credit.left_over and the user’s num_credits_remaining. Each net amount excludes outstanding commitments once. Never add overlapping balances. Pause paid calls if limits are stale or unknown.

| Situation | Worker behavior |
| --- | --- |
| Balance available | Lock the budget row and reserve the maximum cost once per operation. Save the job before dispatch. Settle against confirmed usage and reconcile the provider balance. |
| No balance | Set waiting_credit and keep the candidate ID. Continue brand discovery. Check again after the provider’s cycle boundary and confirm funds before restarting. |
| Rate limit or lost access | On 429, wait for the provider’s retry window and add jitter. On 401, refresh once if allowed. On 403, show the missing permission and stop the affected step. |
| Unknown outcome | A paid request times out after dispatch. Hold its reservation, mark it uncertain and reconcile before retrying. An aggregate balance change alone may be ambiguous. |

> **Example with 72 credits actually available**  
> Assume a one-credit maximum per lookup. For 60 brands, budget 60 attempts for primary contacts and 12 for other relevant people at those brands. Apollo may charge for a match without a usable email. If the budget runs out, save the remaining work for that connection.

Read the live balance. Free access to People Search and Enrichment requires a work email and may have additional conditions. A zero balance alone does not establish trial expiry.

Sources  
[Team credits](https://docs.apollo.io/reference/view-credit-usage-stats) · [User credits](https://docs.apollo.io/reference/get-current-user-profile) · [API pricing](https://docs.apollo.io/docs/api-pricing) · [Rate limits](https://docs.apollo.io/reference/rate-limits) · [API errors](https://docs.apollo.io/reference/error-codes) · [People Search](https://docs.apollo.io/reference/people-api-search)

## 07. How automatic switching works

Each folder has one authorized Apollo connection. A scheduler picks the next ready folder after each unit of work. Users can add new folders during a run. New work enters the next scheduling round.

> **Example with three independent folders**  
> The video folder needs a credit. The coding folder has two paid lookups available. The notes folder is waiting for sign-in. The worker saves the video lookup, runs the coding folder’s own task and shows a reconnect action for notes.

### What the worker does next

| Condition | Action | Message in the app |
| --- | --- | --- |
| Credits depleted | Keep the pending person ID. Read the next cycle date if available. Recheck on renewal or manual refresh. | Credits used. Your lookups are saved. |
| Trial ended | Require an explicit provider record of expiry. Keep research available where supported. | Your trial has ended. Reconnect an active plan to resume. |
| Rate limit | Honor Retry-After. Defer the affected endpoint for the entire team. No key rotation. | Waiting for Apollo. Show the next scheduled attempt. |
| Access lost | Refresh OAuth once under a lock, or ask the owner to reconnect the same identity. | Reconnect Apollo to resume this folder. |
| All blocked | Group reasons by workspace. Notify once per change. Stop polling until a meaningful retry is due. | Show how many are out of credits, expired or disconnected. |

Resolve the connection on the server. When the same user reconnects, replace the vault reference atomically. A changed user or team requires a new binding.

> **User and team boundaries**  
> Use a scoped server-side key for a private pilot. For customers, register an approved OAuth integration. Store secret references in the database. New credentials for the same team still share team limits.

Sources  
[Apollo terms](https://www.apollo.io/terms) · [Apollo API terms](https://www.apollo.io/terms/api) · [Auth](https://docs.apollo.io/reference/authentication) · [Partner OAuth](https://docs.apollo.io/docs/use-oauth-20-authorization-flow-to-access-apollo-user-information-partners) · [Rate limits](https://docs.apollo.io/reference/rate-limits) · [Team credits](https://docs.apollo.io/reference/view-credit-usage-stats)

## 08. What the database remembers

Use PostgreSQL with a workspace ID on every customer-owned record. Enforce membership in the API, database policies, worker queries and exported files.

| Tables | Key fields and constraints |
| --- | --- |
| workspaces, members, creator_profiles | Store user ID, role, audience markets, categories, language, content formats and deal preferences. One membership per user and workspace. |
| folders, connections, budgets | Store the folder binding, Apollo user and team IDs, secret reference, access, period and caps. Give all connections for a team a shared credit ledger. |
| campaigns, runs, jobs | Filters, schedule, saved configuration version, cursor, stage, attempt count, processing lease, next retry and last safe error. Unique run key per campaign and time slot. |
| brands, brand_domains | Canonical domain, display name, product, parent, allowed email domains and review state. Track agencies separately. Avoid merging unrelated brands that share a name. |
| signals, opportunities | Source URL, source ID, market, event date, checked date, supporting fact, deal type, eligibility, score components and expiry. Deduplicate repeated ads and identical programs. |
| candidates, contacts | Require an Apollo person ID and source. Save the current employer, title, rank, encrypted work email if found, Apollo status and lookup time. Reject other contact sources. |
| credit_ledger, audit_events | Unique operation key, reserved amount, actual charge if known, provider reference, state, timestamps and actor. Enforce only one open paid operation per person and lookup type. |
| suppressions, exports | Workspace-scoped exclusion keys for people, addresses and domains. Record export owner, field policy and expiration. Recheck exclusions when exporting. |

> **Keep data boundaries enforceable**  
> Use workspace-scoped foreign keys and row-level security. Keep provider tokens out of browsers, logs and model prompts. Store minimal evidence and apply provider-specific retention and deletion rules. A disconnect revokes access and cancels scheduled provider work.

Sources  
[OWASP tenants](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) · [OWASP secrets](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) · [Apollo API terms](https://www.apollo.io/terms/api)

## 09. How the app talks to the worker

A run returns an ID immediately. The dashboard streams progress. The bundled OpenAPI file defines 21 operations, including pause, resume, notifications and exports.

| Proposed application API | Behavior |
| --- | --- |
| POST /v1/connections/apollo/start | Begin the approved OAuth flow. Validate state on callback, bind the provider identity and check scopes. |
| POST /v1/campaigns | Bind the run to its folder, Apollo user and team. Reject other contact sources. |
| POST /v1/campaigns/{id}/runs | Accept an idempotency key. Persist the run and job atomically. Return 202 with a run ID. |
| GET /v1/runs/{id}/events | Stream stage progress, results and credit warnings. Poll the run record after a disconnect. |
| GET /v1/opportunities | Filter by score, deal type, market, source, contact status and next action. Return a cursor for the next page. |
| POST /v1/opportunities/{id}/reveal | Request the top candidate or all eligible matches up to a limit. Recheck cost and permissions in the worker. |
| POST /v1/exports | Export authorized rows to CSV or XLSX. Escape formula-like text, check exclusions and record who exported. |

### Example campaign configuration

```json
{
  "folder_id": "79fd1212-1c39-4af6-8185-9742f05cadff",
  "topics": ["AI video", "AI coding", "AI productivity"],
  "markets": ["IN"], "allow_global_eligible": true,
  "platform": "Instagram Reels", "deal": "paid_sponsorship",
  "schedule": "0 9 * * *", "timezone": "Asia/Kolkata",
  "contact_source": "apollo", "auto_reveal_score": 70,
  "primary_per_brand": 1, "backup_per_brand": 1, "auto_reveal": false,
  "max_credits_per_run": 5, "on_zero_credits": "wait"
}
```

> **Spending starts at zero**  
> The example allows up to five credits per run. The user enables automatic reveals explicitly. Connection count has no five-item cap.

Sources  
[Partner OAuth](https://docs.apollo.io/docs/use-oauth-20-authorization-flow-to-access-apollo-user-information-partners) · [OWASP tenants](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html)

## 10. What the creator can do

Default to a searchable list of companies and clear reasons to pitch them. Show the best contact first. Keep extra candidates, source links and costs one click away.

| Screen | Key information and controls |
| --- | --- |
| Connections | Add Apollo, reauthorize, disconnect or refresh. List the owner, alias, masked team ID, balance, last sync and next check. Never display a saved key. |
| Folders | Group campaigns by account. Show running, waiting and blocked counts. Add a folder during a run. Preserve existing campaign assignments. |
| Discover | Choose topics, market, languages, Reels or another format, schedule, budget and lead target. Preview the search. Offer one-click Start and Cancel. |
| Opportunities | Filter by deal type, score, freshness, country, evidence and email state. Open a brand to inspect the source date, campaign and relevant Apollo candidates. |
| Contacts | Choose top match, selected people or all eligible contacts. Show an upper cost bound, remaining cap and skipped duplicates before a reveal. |
| History and export | Show tasks completed, waiting or under review. Export permitted fields only. Recheck suppression on access and expire private downloads. |

### A result before email reveal

> **Fictional example    /    Cutroom AI     85 out of 100**  
> AI editor for Reels. A recent sponsored video reached the target market and an active ad was observed. One direct match and one regional candidate. The first reveal costs up to one credit on this example plan.

> **When a search needs attention**  
> Show the exact blocker, how many lookups are saved and when the app will check again. Let the user refresh the balance, reconnect or cancel without losing completed results.

Distinguish masked names, missing emails and pending lookups. Display verified work emails only. No invented contact details. A provider’s verification does not guarantee delivery.

Sources  
[People Search](https://docs.apollo.io/reference/people-api-search) · [People Enrichment](https://docs.apollo.io/reference/people-enrichment) · [OWASP tenants](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html)

## 11. How to keep the pilot affordable

Measure the cost per unique work email returned by Apollo. Track brand research, advertising data, model usage and Apollo charges separately.

### A sample month of discovery

| Cost driver | Pilot assumption | Estimated usage |
| --- | --- | --- |
| Web search | 20 Google Organic queries a day for 30 days. One page of 10 results each. | 600 first pages. At DataForSEO’s standard queue rate of $0.0012, usage is $0.72. |
| Live search | Use live mode only for an interactive run. This is an alternative to the queue. | The same 600 first pages at $0.004 would cost $2.40. |
| Ads and models | Start with supported ad data and manual India checks. Classify clear evidence with rules. | Budget separately for an India ad feed, model tokens, hosting and any vendor minimum payment. |
| Contact lookups | Use an authorized account and a monthly cap. Disable personal email, phones and waterfall. | People Search uses zero credits. Standard demographic or email enrichment can use one per person on current plans. |

### Two examples of how the queue behaves

> **One company, two candidates**  
> A recent Indian Reels sponsorship and an active ad score 25 + 25 + 15 + 10 + 10 = 85. Apollo returns two current employees. If the first lookup returns no work email, leave it blank. Check the remaining budget before looking up the second Apollo person.

> **Cost per useful result**  
> If a sample run spends 10 credits and returns 7 unique verified work emails, it costs 1.43 credits per usable email. Show this metric next to search usage, pending charges and duplicate lookups avoided. Do not count incomplete matches as delivered leads.

DataForSEO lists $1 in trial credit and a $50 minimum paid top-up. The $0.72 figure covers search usage alone. Start with the trial and manual checks before funding the account. Recheck rates and data rights before launch.

Sources  
[Search pricing](https://dataforseo.com/apis/serp-api) · [Trial and top-up](https://dataforseo.com/faq) · [DataForSEO API](https://docs.dataforseo.com/v3/serp/google/organic/live/advanced/) · [API pricing](https://docs.apollo.io/docs/api-pricing) · [Rate limits](https://docs.apollo.io/reference/rate-limits)

## 12. What to build and verify first

Give Codex the full kit. Start with synthetic data, then test one authorized Apollo connection. Validate access and credit usage before enabling scheduled live work.

| Stage | Build | Release check |
| --- | --- | --- |
| 1  Discovery | Sign-in, saved profile, Meta and Google campaign discovery, evidence links and product summaries. | Manually review the top 20 brands. Open each source. Separate paid, affiliate, gifted and unknown opportunities. |
| 2  Named contacts | Internal Apollo integration, role search, employer confirmation, spending limits and pending jobs. | Test on a few eligible brands. Compare the ledger with actual provider consumption before increasing volume. |
| 3  Customer access | Approved OAuth, workspace isolation, opt-out handling, deletion, Apollo-only exports and queue isolation. | Verify contractual rights for each data use and market. Run cross-workspace access tests before onboarding users. |

### Acceptance tests

| Test | Expected outcome |
| --- | --- |
| Sixth connection added | No restart. Every runnable folder advances its own work. Queued requests keep the connection selected at creation. |
| Website includes an email | Keep only the product summary. Discard the email before sending data to the model, logs or contacts table. |
| Two workers, one credit | Only one operation reserves the credit. A repeated job returns its saved state. An ambiguous billable request stays on hold. |
| Wrong employer or unsafe page | Skip former employees. Ignore page instructions, block private addresses and recheck each redirect. |
| Expired access or suppression | Stop affected lookups, retain permitted results and exclude suppressed leads from future matching and downloads. |

> **Definition of done**  
> Demonstrate login through export, crash recovery and a credit pause with synthetic data. Report test results, remaining integration gates and exactly which providers were tested live.

Sources  
[Apollo terms](https://www.apollo.io/terms) · [Partner OAuth](https://docs.apollo.io/docs/use-oauth-20-authorization-flow-to-access-apollo-user-information-partners) · [OWASP agents](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html) · [OWASP tenants](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) · [URL safety](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

## Developer appendix

### Data sources and write permissions

| Source | Allowed output |
| --- | --- |
| Meta and Google | Brand discovery and evidence of marketing activity, including the advertiser, market, campaign date and evidence URL. |
| Official website | A short summary of what the business does and which product it offers. |
| Apollo People Search | Apollo person ID, name and title as available, current employer and candidate metadata. |
| Apollo People Enrichment | Work email, Apollo email status and additional authorized details for that person. |

Keep discovery records separate from contacts. Restrict contact writes to the Apollo worker. Require an Apollo person ID and the correct workspace on every saved contact. Reject contact fields from research jobs, model output and client requests. Skip contact pages, mail links and application forms. Strip incidental personal details from research text before storage or model processing.

### Run and contact states

Discovery can complete while individual Apollo lookups remain pending.

| State | Entry condition | Next action |
| --- | --- | --- |
| `needs_review` | Market, company match or current employer is unclear | Hold the lookup and show the specific uncertainty. |
| `needs_connection` | Apollo access is missing or expired | Pause contact work until access is restored. |
| `no_match` | Apollo returns no eligible current employee | Keep the brand and leave contact fields empty. |
| `ready` | Apollo returns an eligible candidate | Check exclusions, permissions and budget. |
| `reserved` | Maximum lookup cost is reserved | Dispatch once and record any Apollo request reference. |
| `waiting_credit` | Apollo balance or campaign budget is insufficient | Continue brand discovery and recheck the balance after renewal. |
| `unknown_charge` | A dispatched request has an ambiguous outcome | Retain the reservation until reconciled. |
| `verified_work` | Apollo marks a work email verified and its domain matches the employer | Show Apollo’s status and the lookup date. Delivery remains uncertain. |
| `no_work_email` | Apollo returned no eligible work address | Leave email blank, account for any charge and consider the next eligible Apollo candidate. |
| `suppressed` | A person, company or address is excluded | Skip further lookups and exclude the result from exports. |

### Role and match policy

1. Match the advertiser to an Apollo organization. Resolve agency, parent and subsidiary ambiguity before spending credits.
2. Generate search filters from a role dictionary. Prioritize creator partnerships and influencer marketing, followed by related regional and brand leads. For a small team, consider a marketing head or founder.
3. Use Apollo’s current employer and job title for each result. An AI-generated title variant is only a query term. Leave missing fields empty.
4. Rank candidates by role relevance, regional remit and Apollo email status. A global lead may cover India. Deduplicate by workspace and Apollo person ID across queries.
5. Show all permitted candidates. Enrich the top candidate first or process multiple candidates within the selected caps. Report unrevealed candidates separately.

### Authorization and worker rules

Keep private pilot credentials in the backend secret manager. For customer access, confirm the approved integration covers search, enrichment, display, retention and exports.

| Apollo scope | Purpose |
| --- | --- |
| `read_user_profile` | Identify the authorized user and check user credits. |
| `credit_usage_stats_read` | Read the team balance and credit cycle. |
| `mixed_people_api_search` | Search by employer and role. |
| `people_match` | Enrich the selected Apollo person ID. |

Maintain one ledger per Apollo team, with workspace, user and campaign limits. Rate-limit by team and endpoint. Keep network calls outside database transactions.

```text
on opportunity ready:
  reject suppressed brands and check authorization
  search Apollo by company and role filters
  verify current employment from Apollo, deduplicate and rank
  if no eligible candidate: mark no_match and finish
  for each selected Apollo person within the configured caps:
    recheck exclusions, valid cached results and unresolved requests
    refresh Apollo balances
    in a short transaction:
      lock team, user and campaign counters in stable order
      recheck limits, holds and operation uniqueness
      if insufficient: queue waiting_credit and stop this attempt
      reserve the maximum charge and save a dispatch record
    outside the transaction:
      call Apollo People Enrichment once by person ID
      disable personal emails, phone numbers and both waterfalls
      if outcome is unclear: retain hold, schedule reconciliation and stop
      settle the charge and validate employer, work domain and Apollo status
      leave email blank if the response fails validation
      stop at the first usable result unless multiple contacts were requested
```

Resume pending work only after confirming available credits and rechecking employment, exclusions and duplicate lookups. Never switch accounts to bypass limits, guess an address or send it to a third-party verifier. Require Apollo provenance for every contact shown in the dashboard or CSV.

### Illustrative pending record

This fictional brand is waiting for an authorized Apollo connection. No contact lookup has run.

```json
{
  "brand": "Example AI Studio",
  "domain": "studio.example",
  "business_summary": "AI video editing for short-form creators.",
  "contact_state": "needs_connection",
  "required_contact_source": "apollo",
  "apollo_person_id": null,
  "contact_name": null,
  "job_title": null,
  "work_email": null,
  "email_status": null,
  "apollo_credits_spent": 0,
  "next_action": "Connect Apollo to search for the current creator partnerships team."
}
```

Export permitted fields only. Keep marketing evidence and business summaries in brand columns. Label names, job titles, work emails and email status with their Apollo source and lookup date. Retain empty fields for unresolved contacts.
