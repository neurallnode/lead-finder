# Local provider setup

The default demo uses synthetic records. It never needs a provider login. Live mode keeps its own PostgreSQL database and uses the current OS account’s credential store. There is no shared owner service. Each person runs this repository independently.

## Connect a contact provider

After setup, run `npm run stop` to close the demo and `npm start -- --live` to open the private workspace. Choose **Connections**, then **Add connection**. Select a provider and enter credentials in the [local form](screenshots/live-form.png) or [Snov.io form](screenshots/live-snov.png). The server checks the account and saves credentials in your OS keyring. Create a folder for that account. In Discover, use that folder to route searches and reveals. Each run stays on one account even when it runs out.

| Provider | Credentials | Contact workflow |
| --- | --- | --- |
| [Apollo](https://docs.apollo.io/reference/get-current-user-profile) | API key with profile, usage, people search and enrichment access | Search first and reveal selected work emails. Approved OAuth is also supported. |
| [Prospeo](https://prospeo.io/api-docs/search-person) | API key | One paid people search page per domain. A reveal may cost another credit. |
| [GetProspect v2](https://getprospect.com/api-docs/credits-and-limits) | API key | People search followed by optional paid enrichment. An unconfirmed charge stays on hold. |
| [Hunter](https://hunter.io/api-documentation/v2/) | API key | One Domain Search page of up to ten results. Only verified work emails with matching roles are kept. No second reveal is needed. |
| [Snov.io](https://snov.io/api) | Client ID and client secret | Domain prospects search and email lookup are separate tasks. Charges are estimated from results and can overstate repeat costs. |

For a search with only a contact API, pick **Custom goal** and enter company domains such as `hunter.io`. Direct domains have no sponsorship or hiring evidence, so automatic reveals stay off. For automatic discovery of companies and evidence, set up DataForSEO and optionally Meta.

**Total credits** combines known, current whole search or email credits after local reservations. It excludes separate verification, phone and money balances. Shared team balances count once, limited by available user balances. A plus sign flags missing balances. Click the total for the breakdown. Credit prices and benefits vary by plan. For services without a stable team ID, including Snov.io and some Prospeo accounts, only one active live connection per provider is allowed to avoid counting the same balance twice. Local caps and holds can reduce spendable amounts. Without an exact confirmed cycle rollover, the worker keeps the previous cap and conservative balance.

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

- **Discovery.** For eligible EU markets, the [Meta Ads Archive](https://developers.facebook.com/docs/graph-api/reference/ads_archive/) check runs before Google. India-only commercial ad coverage is unknown. A missing or failed Meta query does not prevent Google search. [Google Organic](https://docs.dataforseo.com/v3/serp/google/organic/task_post/) supplies campaign evidence. [Google Jobs](https://docs.dataforseo.com/v3/serp/google/jobs/task_get/advanced/) supplies hiring evidence. Search terms, selected companies, markets and languages go to the relevant search provider. Search results need a usable employer domain. Official websites can receive a bounded public HTTPS request for a product summary. The app does not pull contacts from those pages.
- **Apollo contacts.** The private adapter needs [profile](https://docs.apollo.io/reference/get-current-user-profile), [team credit](https://docs.apollo.io/reference/view-credit-usage-stats), [People Search](https://docs.apollo.io/reference/people-api-search) and [People Enrichment](https://docs.apollo.io/reference/people-enrichment) access. The provider receives company domains and role filters for search, and a selected person ID for a reveal. It can return masked names or charge for a lookup without a usable address. The app disables phone, personal email and waterfall lookups. Only a matching current employer, verified status and matching work domain qualify an address for display. The result does not guarantee delivery.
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
