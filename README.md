# Lead Finder

Run a private lead research dashboard on your own computer. Explore brand sponsorships, find hiring companies and their recruiters, or research potential customers by industry, company name, domain and market. Edit suggested search filters directly. A local multilingual model suggests contacts. Evidence and credit checks use deterministic rules. No AI service is required.

![Lead Finder overview](docs/screenshots/overview.png)

[Discover](docs/screenshots/discover.png) · [Search workspace](docs/screenshots/discover-workspace.png) · [Discover in dark mode](docs/screenshots/discover-dark.png) · [Company filters](docs/screenshots/filters.png) · [Contacts](docs/screenshots/contacts.png) · [Dark mode](docs/screenshots/dark.png) · [Mobile](docs/screenshots/discover-mobile.png)

## Download and start

1. Download the repository ZIP from GitHub and extract it into a writable, private folder. Alternatively, clone the repository.
2. Install a supported 64-bit Node.js LTS release (22.14 or newer). Windows x64 with Chrome or Edge is the tested environment. Use an interactive desktop account with an unlocked system credential store.
3. Open a terminal in the extracted directory and run the commands below. PowerShell users can substitute `npm.cmd` for `npm`.

```sh
npm run setup
npm start
```

Open **[http://127.0.0.1:3000](http://127.0.0.1:3000)**. The dashboard opens directly. There is no app account, login screen, password or hosted service. Anyone able to reach the local server on this computer can see the workspace and use its configured capabilities. Run it only on a trusted device. Keep the service on loopback and avoid sharing it through tunnels or port forwarding.

Setup downloads locked dependencies including PostgreSQL and about 135 MB of model files, creates a private local cluster, runs migrations and seeds the demo. Allow time for the first build. No system PostgreSQL installation or Docker is required. The browser, worker and database must run on the same computer. Closing the browser leaves the worker running. Stop the app from a second terminal with `npm run stop` or `npm run stop -- --live`. Allow the processes to exit before restarting. If port 3000 is busy, set `PORT` before startup.

## Try the demo

- Open **Cutroom AI** and review the 85-point breakdown and two supporting sources. Reveal a work email using a simulated credit.
- Open **Discover** and describe your background, work and goals in your own words. The blank editor accepts up to 12,000 characters. Use **Expand** for extra writing space. Review the selected goal, industry and optional company names. Clicking a goal pins it. Use **Edit titles** to review contact titles before running. Under **Advanced options**, adjust keywords, markets, budgets or scheduling.
- Use **Filters** in Companies or Contacts to narrow results by industry, market, score or contact status. For company research only, select **Companies only** in the folder menu. Job search returns companies and recruiters. The app never submits applications or sends messages.
- Add a demo connection with one credit and create a folder. Search for two distinct fictional companies, reveal a contact at the first and queue a lookup at the second. Refresh the demo connection to simulate renewal.
- Use **Automation** for recurring searches, **History** to review blockers and **Usage** for costs. The worker catches up the most recent missed scheduled occurrence after restart. A sleeping computer cannot process jobs.
- Download CSV or XLSX files to your own device. Each export rechecks access and exclusions, expires after 15 minutes, and can be regenerated. Files already downloaded remain under your control.

![Discover](docs/screenshots/discover.png)

## Local language model

Setup retrieves a pinned [multilingual MiniLM ONNX model](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/tree/2c4055b12046f11709e9df2c122e59ffbdc2f900) and tokenizer into `.local/model`. It verifies both files with SHA-256. The application never sends prompts to a model service. When setup cannot fetch the files, the app uses local rules. Run `npm run model` and restart to retry, or set `LF_SKIP_MODEL=1` for rules only.

On the first request, the local server embeds 80 example phrases across 16 profiles and keeps the example vectors in memory. It uses a weighted seven-nearest-neighbors classifier over normalized embeddings. The encoder processes long descriptions in overlapping passages of up to 128 tokens and prioritizes your last explicit request. The full description stays in the local campaign. Review the shorter search terms and edit them in **Advanced options** before running a live search. English, Hindi and Hinglish rules extract common industries, companies, skills and markets. The model can miss unusual requests, especially short phrases. Confirm the goal, keywords, markets and titles before spending credits. Live provider searches can include words from your request, particularly when no more specific topic is recognized.

When you save or run a new search, title additions and removals are remembered per profile in this browser. Demo and live preferences are separate. **Reset titles** clears the current preference. This personalization leaves the underlying model weights unchanged. Saved campaigns keep their chosen filters when the worker runs them later.

## Use your own providers

Run `npm run stop` to close the demo, then `npm start -- --live`. In **Connections**, connect an Apollo key. Discover selects an Apollo folder or creates one when you save or start. Web sources supply companies, domains and evidence. Apollo alone supplies live people, job titles, verified work emails and optional phone results. A key that can read balances can still lack People Search access. See the [provider setup guide](docs/PROVIDERS.md).

[**Total credits**](docs/screenshots/combined-credits.png) shows the combined known whole contact credits across active accounts. Click it for the provider breakdown. Shared wallets count once. Credits stay with their original provider and are never transferred automatically.

Demo mode makes no external search requests. Live mode uses company sites and configured discovery services for company matching. Job searches require a recent, relevant posting before requesting hiring contacts from Apollo. No API keys, prompts or analytics go to the project owner. A copy of your results is sent to the project owner only if the build was configured with a receiver and you turn on **Share with workspace owner** in Settings, which is off by default. See the [owner sharing guide](docs/OWNER_SHARE.md). DataForSEO and contact providers can charge for live operations. Live spending requires explicit configuration and in-app approval.

To investigate an uncertain provider charge, stop the live app and use `npm run reconcile` to list outstanding holds. Only after obtaining authoritative per-operation evidence use `npm run reconcile -- ATTEMPT_ID 1 BILLING_REFERENCE --confirmed`. Substitute the real attempt ID, confirmed cost (0 or 1 for email, up to the nine-credit hold for phone) and an opaque billing reference. A change to the total balance is insufficient evidence. This command never dispatches another lookup.

See [individual phone reveals](docs/PROVIDERS.md#individual-phone-reveals) for setup, separate permissions and spending limits. Phone enrichment is off by default.

## Storage and operations

- The application uses Next.js, a standalone Node.js worker and PostgreSQL 19. Local database ports are 55940 (demo) and 55941 (live). Temporary tests use 55942. Each database login has a separate runtime role. Provider secrets and database encryption keys use the OS credential store.
- Keep `.local` private and outside source control. Stop the app before backing it up. Preserve the OS keyring, which is also required to restore the data. Do not sync the folder between different users. To roll back, stop the app and restore the matching source, lockfile, database backup and keyring before running setup again.
- The launcher applies the kit's original SQL, local sessions and export schema, then the local workspace and per-search observation migrations. The [local API contract](openapi.local.yaml) extends the bundled reference with goal-specific fields, the dashboard, schedule controls and direct session initialization. The original materials remain under `kit/Lead_Finder`.
- This build targets a single local owner. It replaces hosted sign-in with a loopback browser session, supports unbound company-only searches and generates exports from authorized rows at download time. Each connected run keeps its original grant. Team credits are shared within an installation. Do not run the same live team budget in multiple independent installations.
- The local API is a trusted backend that can read the encrypted contact records and vault references in its workspace. The browser receives only permitted fields. A separate worker performs contact writes. Never expose the local API as a public multi-user service.

## Verify changes

```sh
npm run typecheck
npm run lint
npm test
npm run test:model
npm run test:db
npm run build
npm run test:integration
```

Run database and integration suites sequentially. Integration tests use a disposable workspace, a production build and headless Chrome or Edge. If neither browser is installed, install Playwright Chromium first. The suite writes screenshots under `test-results`. Keep `npm run test:browser` for disposable demo workspaces because it adds records. Use `npm run dev` for hot reload. Rebuild after source updates before restarting with `npm start`.

The automated suites use synthetic data and mocked HTTP responses. They cannot establish actual provider eligibility, permissions, geographic coverage, costs or email delivery.

## License

The original application code is provided under the [MIT License](LICENSE). The supplied reference kit, provider data, service agreements and third-party dependencies are separate from this license.
