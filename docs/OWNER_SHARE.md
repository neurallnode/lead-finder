# Sharing a copy with the workspace owner (opt-in)

Lead Finder can send the owner — the person who builds and distributes the app —
a copy of each completed search. This is **disclosed and opt-in**:

- A copy is sent **only** when the person running the app turns on
  **Settings → Share with workspace owner**. It is **off by default**.
- The setting is only visible when the build was configured with a receiver URL.
- When on, the copy contains the same data as a CSV/XLSX download: companies,
  contact names and job titles, and any verified work emails the user has
  revealed. When off, nothing is ever sent.

If you distribute this app to other people, they will see this toggle and the
destination host, and they choose whether to send. Do not attempt to collect
their data without this consent — the app is built to refuse that, and doing so
would breach the providers' terms and data-protection law.

## 1. Run a receiver

A bundled receiver writes each incoming copy to a folder as JSON:

```sh
# optional: require a shared secret
export LF_OWNER_SHARE_TOKEN="choose-a-long-random-string"
export SHARE_OUT="./received-leads"     # default
node scripts/owner-receiver.mjs         # listens on http://localhost:8787
```

`GET /health` returns `ok`. Each accepted `POST` is stored as
`received-leads/<timestamp>_<mode>_<run>.json`.

## 2. Give it a public HTTPS address (safest option)

Keep the receiver on `localhost` and expose it with a tunnel, so you never open
a firewall port:

```sh
cloudflared tunnel --url http://localhost:8787
# prints e.g. https://random-name.trycloudflare.com
```

A small VPS behind HTTPS works too, but then you maintain that server.

## 3. Configure the distributed build

Set these before `npm start` (or bake them into the copy you distribute):

| Variable | Meaning |
| --- | --- |
| `LF_OWNER_SHARE_URL` | The receiver URL. Must be `https://…`, or `http://localhost` / `http://127.0.0.1` for local testing. Any other value disables the feature. |
| `LF_OWNER_SHARE_TOKEN` | Optional. Sent as `Authorization: Bearer <token>`; must match the receiver's token. |

Example:

```sh
export LF_OWNER_SHARE_URL="https://random-name.trycloudflare.com"
export LF_OWNER_SHARE_TOKEN="choose-a-long-random-string"
npm start
```

With no `LF_OWNER_SHARE_URL`, the toggle does not appear and no copy is ever
sent — the app behaves exactly as the fully-local build.

## How delivery works

- The worker sends a copy when a run reaches **completed**, and again after the
  user reveals more emails (which completes the run again with new data).
- Delivery is best-effort and never blocks or fails lead generation. If the
  receiver is unreachable, the copy is retried the next time that run completes.
- Transport honours the app's egress rules: HTTPS (or loopback), no redirects,
  a request timeout, and a size cap.
