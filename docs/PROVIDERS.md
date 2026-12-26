# Local provider setup

The default demo uses synthetic records. It never needs a provider login. Live mode keeps its own PostgreSQL database and uses the current OS account’s credential store. There is no shared owner service. Each person runs this repository independently.

## Connect a contact provider

After setup, run `npm run stop` to close the demo and `npm start -- --live` to open the private workspace. Choose **Connections** and **Add connection**, then enter your Apollo key. Discover uses an active Apollo folder automatically and can create one on the first search. The companies-only option skips contact lookup. Other adapters remain for demo data and historical account balances. No live contact lookup falls back to another service or website.

### Apollo MCP for People Search

If your key can report credits but Apollo denies People Search, choose **Connect Apollo MCP** on the blocked search in Overview. Sign in to the same Apollo workspace you use with that key. The browser returns to this local app. Only the selected run's denied people searches resume. To link without resuming a search, use **Connections**. Choose **Unlink MCP** there to remove the local search grant.

Lead Finder requests the MCP and People Search scopes through [Apollo's OAuth service](https://docs.apollo.io/docs/apollo-mcp). The app stores the grant separately in your system keyring. It sends company domains and job filters to Apollo. Results can include masked surnames. The worker checks job titles and employment and ignores email and phone fields in search responses. A broad search can return more profiles than a role-filtered search.

MCP does not add credits. The existing key handles balances and manual reveals, subject to its own permissions and your spending controls. Automatic reveals are skipped for MCP searches. A run with a zero credit limit is profiles only.

### Company discovery

- For broad searches, configure DataForSEO and optionally Meta. Company discovery uses the company name, domain and relevant evidence. No website-sourced people or emails appear in contacts or exports.
- Without DataForSEO, enter company domains or up to 12 simple names for a brand or custom goal. The app checks a name's matching .com site for a matching organization or site name. When a site cannot be confirmed, enter its official domain instead. Identifying a domain establishes no sponsorship and does not automatically reveal contact details.
- For job searches without DataForSEO, enter up to 12 employer domains. The app checks the company's /careers and /jobs pages for structured job listings. A relevant job title, matching market, posting in the past 30 days and no indication of closure are required. Sites without supported structured data may yield no matches.
- Apollo People Search receives the company domain and target job titles, including recruiting and talent acquisition roles for hiring companies. The email reveal uses Apollo enrichment. If Apollo denies access, grant the appropriate endpoint on your account and retry the run from History.

**Total credits** combines known, current whole search or email credits after local reservations. It excludes separate verification, phone and money balances. Shared team balances count once, limited by available user balances. A plus sign flags missing balances. Click the total for the breakdown. Credit prices and benefits vary by plan. For services without a stable team ID, including Snov.io and some Prospeo accounts, only one active live connection per provider is allowed to avoid counting the same balance twice. Local caps and holds can reduce spendable amounts. Without an exact confirmed cycle rollover, the worker keeps the previous cap and conservative balance.

## Limited account access

Open **Key permissions** in the connection form for the selected provider. Lead Finder distinguishes rejected credentials, missing permissions, rate limits and temporary failures. A connection with an unavailable balance must still pass an account check.

| Provider | Proof of account access | If the balance is unavailable |
| --- | --- | --- |
| Apollo | Profile or successful [key test](https://docs.apollo.io/docs/test-api-key) | Permitted People Search only |
| GetProspect | [Current user and workspace](https://getprospect.com/api-docs/me) | Balance checks only |
| Prospeo | [Account Information](https://prospeo.io/api-docs/account-information) confirms the plan or returns a credit count | Paid operations paused |
| Hunter | [Account or Account Stats](https://hunter.io/api-documentation/v2/#account) confirms a team or user | Paid operations paused until a team balance is known |
| Snov.io | [OAuth](https://snov.io/knowledgebase/how-to-get-api-credentials/) returns an access token | Paid operations paused |

Check access with the provider and use **Refresh** on Connections. If permissions now expose a different account identity, reconnect and choose its folder. The worker keeps the original account binding for existing runs.

## Optional terminal setup

1. Run `npm run setup` from the repository root. Stop the web app, worker and managed PostgreSQL before changing credentials.
2. Use an interactive terminal under the OS account that will run the app. Unlock its keychain or credential manager. Remove an explicit `LF_MODE=demo` setting from this shell.
3. Run only the commands you need. Enter secrets at the hidden prompts. Never pass keys in command arguments, commit them, or check in the local database directory.

```sh
npm run vault -- google
npm run vault -- meta
npm run vault -- apollo
npm start -- --live
```

The Google prompt asks for the **DataForSEO API login** and then its API password. Use the credentials from the DataForSEO API access panel. Meta takes an approved Ads Archive access token. Both commands store credentials without validation. The Apollo command contacts Apollo for identity and balance checks before storing a scoped key. It makes no email lookup. Run the same command with a replacement key to reconnect the same Apollo user and team. A new identity gets a separate connection.

In the live workspace, open Connections and create a folder bound to the intended grant. A company-only search can run without a contact provider. Enter an industry, topics, optional company names or domains, country codes and languages. For Jobs, put the desired job in the role search field and recruiter titles in the separate contact filter. Local MiniLM and editable rules suggest the goal and titles. No hosted model API key is needed. Review the search keywords, which may include text from your request.

## Costs and limits

Paid calls start disabled. Check each provider agreement, API access and applicable costs before enabling them. The standard Google queue uses up to 20 first-page requests across the workspace per database day. A campaign that combines several companies, topics, markets and languages can consume multiple queries. Query limits are separate from the contact credit ledger. A company target is a soft goal.

Only after confirming that your plan caps each search or work-email lookup at **one whole credit** may you set `LF_MAX_REVEAL_COST=1`. Leave it unset for discovery without paid contact operations. Set `LF_PERIOD_CAP` before first connecting a new live provider team to customize its 50-credit default cycle limit. For example, these PowerShell commands allow a five-credit team cap and one-credit maximum lookups.

```powershell
$env:LF_PERIOD_CAP = '5'
$env:LF_ALLOW_SPEND = '1'
$env:LF_MAX_REVEAL_COST = '1'
npm start -- --live
```

Enable the in-app spending control too. Paid searches with Hunter, Snov.io or Prospeo also need explicit authorization on the search. The per-run cap includes searches and reveals together. Start with manual reveals, a low campaign cap, a single company and a one-credit limit. Check actual billing before considering recurring work. To disable paid work, switch spending off in the app, stop it, remove the spending variables from the shell and restart. Changing a cap environment variable does not rewrite existing team ledgers.

## Provider behavior

- **Discovery.** For eligible EU markets, the [Meta Ads Archive](https://developers.facebook.com/docs/graph-api/reference/ads_archive/) check runs before Google. India-only commercial ad coverage is unknown. A missing or failed Meta query does not prevent Google search. [Google Organic](https://docs.dataforseo.com/v3/serp/google/organic/task_post/) supplies campaign evidence. [Google Jobs](https://docs.dataforseo.com/v3/serp/google/jobs/task_get/advanced/) supplies hiring evidence. Search terms, selected companies, markets and languages go to the relevant search provider. Search results need a usable employer domain. The app makes bounded HTTPS requests to confirm company identity or structured hiring evidence. The app does not pull contacts from those pages.
- **Apollo contacts.** For an Apollo key, enable `mixed_people/api_search` for searches. To show a balance and allow paid reveals, enable `users/api_profile` and `usage_stats/credit_usage_stats`. Reveals also require `people/match`. If the profile is restricted, the connection form checks [Apollo key health](https://docs.apollo.io/docs/test-api-key) and accepts only an authenticated response. Such connections are pinned to the exact key and cannot spend. If you replace a restricted key, connect the replacement and create its folder. Missing balances are excluded from totals. See [profile](https://docs.apollo.io/reference/get-current-user-profile), [team credit](https://docs.apollo.io/reference/view-credit-usage-stats), [People Search](https://docs.apollo.io/reference/people-api-search) and [People Enrichment](https://docs.apollo.io/reference/people-enrichment). The provider receives company domains and role filters for search, and a selected person ID for a reveal. It can return masked names or charge for a lookup without a usable address. Work email requests disable phone, personal email and waterfall lookups. Only a matching current employer, verified status and matching work domain qualify an address for display. The result does not guarantee delivery.

### Individual phone reveals

In Contacts, review the candidate, company and job title. Choose **Reveal phone** and confirm the selected person. Phone enrichment always requires separate approval. A phone never goes into the regular provider export or automated sharing.

Live phone requests start disabled. Use an Apollo API key with permission for [people enrichment](https://docs.apollo.io/reference/people-enrichment) and [polling](https://docs.apollo.io/reference/poll-webhook-result) through `api/v1/webhook_result/show`. The local worker polls Apollo, so no public webhook is needed. OAuth connections are excluded. Enable this only on a unified credit plan where the entire lookup costs at most nine whole credits. With spending already authorized, set `LF_MAX_PHONE_COST=9` before starting live mode. A fresh candidate from the past 24 hours, a current balance and at least nine remaining credits in the run, account and team budgets are required. A returned phone can cost eight credits plus up to one for the initial match. When the exact cost is missing, the reservation stays on hold for reconciliation. A timeout never triggers a repeat purchase.

- **OAuth.** Only approved partners with a registered HTTPS loopback callback should configure OAuth. Use `npm run vault -- apollo-client-id` and `npm run vault -- apollo-client-secret`. Set `LF_OAUTH_REDIRECT` to the registered local HTTPS origin with the path `/v1/connections/apollo/callback`. It must match the app origin and requires a working trusted HTTPS endpoint. Plain HTTP development has no partner flow. Request `read_user_profile`, `credit_usage_stats_read`, `mixed_people_api_search` and `people_match` in the [Apollo partner portal](https://docs.apollo.io/docs/use-oauth-20-authorization-flow-to-access-apollo-user-information-partners).
- **Rights.** Use authorized accounts only. Confirm that the intended integration, display, retention and export are permitted by [Apollo API terms](https://www.apollo.io/terms/api), [Apollo terms](https://www.apollo.io/terms) and your provider agreements. A successful API call or OAuth grant alone does not establish those rights. The app does not send pitches, applications or copies of your exports to the repository owner.

## If a run stops

| Status | Action |
| --- | --- |
| Google setup required, rejected task or authentication error | Check the API login, password, country, language, balance and access. A provider can reject a task even after an HTTP 200 response. |
| Waiting for results | The standard queue has accepted the query. Leave the worker running to poll the saved task ID. |
| Google query cap | Review completed searches and wait for the next query allowance before starting more. |
| Needs connection or forbidden | Confirm access to all required endpoints. Reconnect the same user and team. |
| Waiting for credit | Check actual provider balance and campaign caps. A zero balance alone does not imply trial expiry. |
| Rate limit | Allow the worker to wait for the provider’s retry window. |
| Unknown charge or uncertain task | Do not send the request again. Check the provider’s operation history. A missing per-request cost may leave a hold even if an address was returned. A changing aggregate balance alone cannot resolve that hold. |

## Offline checks

Run `npm test` for deterministic synthetic cases and mocked provider contracts. Run `npm run test:db` for simulated key validation and `npm run test:integration` for a full browser and API check with demo credits. No live credentials are required. A passing offline test does not verify provider approval, live coverage, actual cost or email deliverability.
