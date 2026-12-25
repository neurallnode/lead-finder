# Verification record

25 December 2026 • Examples are fictional. No live provider key was used and no Apollo credits were spent.

| Check | Result |
| --- | --- |
| Node.js 24.24.0 | 18 of 18 offline tests passed, including 128 folders, 256 tasks, one remaining credit across grants, unknown charge retention, access loss, notice deduplication, unsupported source rejection and stale evidence. |
| Example search | Cutroom AI scored 85/100. Two eligible candidates remained. The demo selected the creator specialist, used one simulated credit and emitted a zero-credit notice. |
| PostgreSQL 17.5 via PGlite | Schema and single-session negative checks passed for role boundaries, workspace isolation, suppression, source restrictions, binding and credit accounting. |
| PostgreSQL 19.0 local server | Repeated the SQL checks. A two-session test observed a real lock wait on the last credit. The first transaction reserved it. The second received waiting_credit. One attempt was recorded and zero credits remained. |
| OpenAPI 3.1 | Swagger Parser accepted 21 operations. Fifteen positive and negative JSON Schema cases passed for campaign setup, reveal modes and Apollo-only results. |
| Architecture | 12 PDF pages rendered and inspected. All 51 PDF source links have matching targets in ARCHITECTURE.md. |

These checks cover the reference package. They do not validate a deployed app, UI, third-party authorization, real email accuracy, actual charge amounts, ad coverage, provider uptime, real OAuth callbacks, or sustained production throughput. Check these separately during implementation. Automatic rotation through self-serve trials for the same job is excluded.
