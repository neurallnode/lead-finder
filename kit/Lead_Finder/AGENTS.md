# Lead Finder implementation instructions

Build the product in this workspace. Read START_HERE.md, ARCHITECTURE.md, docs/BUILD.md, docs/PROVIDERS.md, openapi.yaml and the database notes. Keep these reference materials and their tests. If an app already exists, adapt it in place. Treat the kit directory as documentation when the containing repository already has an app. Do not overwrite an existing AGENTS.md.

## Nonnegotiable behavior

- The first audience is an Indian tech creator pitching paid Instagram Reels to AI brands worldwide. The interface is English. Make markets, languages, niches, schedule, approval mode and caps configurable.
- Check Meta ad coverage first, then search Google results regardless of Meta success. The official site may only describe the business and product. Research adapters never populate person or email fields. Do not visit team, contact or application pages for contacts.
- Only the authenticated Apollo adapter can populate person names, actual designations and work emails in live mode. Never guess, unmask or substitute an address. No alternative contact vendor, third-party verification, phone reveal, personal email option, waterfall or automated outreach.
- Allow any number of authorized connection records and folders. Pin each run to its folder’s grant and creator. Schedule across eligible queues automatically. A blocked job stays on its own grant. Do not cycle additional free trial identities to serve the same job. Keep one team budget across its grants. No credentials in files, logs, LLM input, local storage or the client bundle.
- Start locally in clearly labelled synthetic mode without network calls. Implement live adapters in parallel with mocks. An unconfigured live integration must show a real setup state. Do not silently fill missing live results with fixtures. Leave live spend disabled until the owner enables a capped workflow. Never buy credits or deploy on the user's behalf during this build.
- The reference worker is in memory. Build a real transactional worker and persistence. Implement the missing migrations listed in docs/BUILD.md. Use worker leases and a persistent operation ledger. Do not retry an uncertain billable action automatically.

## Work sequence

1. Run the bundled Node tests and demo. Inspect the schema and contract and log any deviations needed for the host repo.
2. Implement the vertical slice through export and test it in a browser. Continue through the provider, recovery and negative-path milestones in docs/BUILD.md without waiting for credentials.
3. Keep dependencies reproducible. Run type checking, lint, unit, integration, isolation, concurrency and browser tests. Test the production build. Fix any failures within scope.
4. Run locally. Report the actual URL, run commands, migrations, passed and skipped tests, screenshots and any remaining credentials or provider authorizations. Distinguish simulation from live results.
