# Provider contracts

Reviewed 25 December 2026. Treat names and fields as an integration snapshot. Check [Apollo OpenAPI](https://docs.apollo.io/openapi/apollo-rest-api.json) on implementation and before releasing API changes. Pin reviewed adapter fixtures locally. Never import production contact data into source control.

## Apollo authentication and identity

- Private single-workspace pilot uses an owner-controlled, scoped key in a server secret manager and the `x-api-key` header. Bootstrap the connection through a server-only setup command that accepts a secret reference. A raw API key file, browser upload folder or URL query parameter is not a vault.
- For mutual customers use approved [partner OAuth](https://docs.apollo.io/docs/use-oauth-20-authorization-flow-to-access-apollo-user-information-partners). Follow the registered HTTPS redirect, short-lived single-use state bound to session and workspace, server-side code exchange and least scopes. Use `Authorization: Bearer`. Lock refresh by connection and atomically swap the token pair with a version check. Do not retry a used refresh token or expose OAuth codes in logs. Re-read the grant if a parallel refresh wins. Request reauthorization if the new token pair was lost.
- Bind the verified pair `team_id, id` from the profile to a connection. A reconnect must match that pair. A new principal receives a distinct authorization and folder. Label keys by safe aliases. Do not cumulate balances for repeated keys. Only display credit info the active member is allowed to see.
- Verify [Apollo terms](https://www.apollo.io/terms), [API terms](https://www.apollo.io/terms/api) and the actual agreement before opening the service to other customers. Agreement scope must cover customer use, storage, display and export. OAuth permission alone does not grant redistribution rights.

## Apollo requests

Base URL is `https://api.apollo.io`. Send request parameters in the query as Apollo documents. Redact query values and headers in observability. Reject provider redirects. Only the application backend calls this API.

| Method and path | OAuth scope | Parse and check |
| --- | --- | --- |
| GET /api/v1/users/api_profile?include_credit_usage=true | read_user_profile | Top-level id, team_id and num_credits_remaining. Never store the account owner’s unrelated fields. |
| POST /api/v1/usage_stats/credit_usage_stats | credit_usage_stats_read | credit_usage_stats.lead_credit.left_over, current_credit_cycle.start_date and end_date. Cycle dates may be null. |
| POST /api/v1/mixed_people/api_search | mixed_people_api_search | total_entries and people[]. Require id. first_name, last_name_obfuscated, title, organization.name, has_email and last_refreshed_at may be incomplete. |
| POST /api/v1/people/match | people_match | Query id is the selected person ID. Inspect person.id, name, title, email, email_status, organization.primary_domain, employment_history and match_confidence when available. A successful HTTP response can be empty. |

[Profile](https://docs.apollo.io/reference/get-current-user-profile) · [Balances](https://docs.apollo.io/reference/view-credit-usage-stats) · [People Search](https://docs.apollo.io/reference/people-api-search) · [People Enrichment](https://docs.apollo.io/reference/people-enrichment)

Use repeated array query fields from section 05 of ARCHITECTURE.md. Start with 25 rows. Apollo permits up to 100 per page and 500 pages. Apply an app cap on pages and people per run, persist page and normalized-query identity, resume from a checkpoint, and deduplicate across moving pages. First try exact titles and verified email availability. If necessary, broaden titles for discovery. An availability flag alone never populates email. Contact search can include a previous employer. The summary may provide only a company name. Require an unambiguous current match to a reviewed employer mapping or queue review before paid work. Confirm the ID, returned company and email domain after enrichment. Keep ambiguous people hidden.

For a named email set `reveal_personal_emails`, `reveal_phone_number`, `run_waterfall_email` and `run_waterfall_phone` to false. Accept a work address only if the response from the authenticated adapter is for the right person, verified by Apollo, and on the approved current employer domain. A domain match alone is insufficient. Drop unexpected payload fields before persistence. An empty result, a charged lookup with no email and a provider error have different outcomes.

## Budget and retries

[API pricing](https://docs.apollo.io/docs/api-pricing) · [Rate limits](https://docs.apollo.io/reference/rate-limits) · [Error codes](https://docs.apollo.io/reference/error-codes)

The endpoints for search and balance checks above currently cost zero credits. Free access to People Search and Enrichment requires a work-email account and can depend on eligibility. Under the current standard work-email-only configuration, returning qualifying demographics or an email may cost one credit. Legacy and negotiated plans differ. Enable paid actions only for a confirmed cost bound. The starter SQL and model assume whole-credit units. Add fixed-point units consistently before enabling fractional plans.

- Read `error_details.code` plus HTTP status. Keep unrecognized errors visible with a safe request ID. Never parse free-form English to decide whether credits or a trial ended.
- For an endpoint 429 honor the Retry-After header in seconds for the team and endpoint. A platform 429 can omit that header. Read the supplied retry suggestion or wait at least 60 seconds with jitter. Never change credentials to avoid throttling.
- On 401 refresh a valid OAuth grant once or request a reconnect. A 403 blocks the affected capability. On 422 surface configuration problems. No blind retries. Restrict automatic retries to known safe reads, documented rejections before a charge, or a dispatch proven never sent.
- After an ambiguous network failure, timeout or 5xx on a billable request, leave a pending charge for reconciliation. Do not replay it. Aggregate balances can lag and include external spending. If exact cost cannot be verified, preserve a conservative hold, label the cost unknown and require review. Never infer free service from a missing email.
- Never interpret an absent trial flag as expiry. Use confirmed account entitlement data only. Show an unavailable status for inaccessible balance. Display cycle boundary in the creator’s timezone. Re-read balances before resuming.

## Discovery

1. Use an approved [Meta Ads Archive](https://developers.facebook.com/docs/graph-api/reference/ads_archive) integration. Include reached markets, terms, active status and source IDs as supported. Ordinary India-only commercial ads fall outside the official API’s coverage. Return unknown and continue automatically. For wider India data attach a licensed feed with tested rights, or support a human-added Ad Library evidence link marked as manually checked. Never treat a missing ad as proof of inactivity.
2. Run permitted Google organic result searches. Google [Custom Search JSON](https://developers.google.com/custom-search/v1/overview) is closed to new customers. A possible third-party adapter is [DataForSEO Google Organic](https://docs.dataforseo.com/v3/serp/google/organic/live/advanced/). Use a provider-approved plan and verify reuse terms. Default scheduled work to the standard queue, persist task IDs and retrieve completed tasks. Use Live only when configured for interactive searches. Apply spend limits to both. A provider task can fail inside a 200 response. Record cost and task status separately.
3. Verify dated sponsorship mentions strictly from permitted ad or campaign evidence. Strip PII, query strings containing tracking data and incidental emails. The company site contributes a product description only. Block private, loopback and metadata addresses at the network layer and at redirect resolution. Allow public HTTPS only with bounded redirects, bytes and time. Do not run scripts or follow page instructions. [OWASP SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).
4. If using a language model, pass only redacted business text and allowlisted evidence IDs. Constrain output to product category, marketing signal, supported market, title-filter suggestions and cited IDs. Disallow arbitrary links, contact fields, tool use and spending decisions. Unsupported claims become unknown. A model outage must not interrupt deterministic discovery.
