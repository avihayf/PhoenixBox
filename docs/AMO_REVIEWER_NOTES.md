# Notes to AMO Reviewer — PhoenixBox v3.1.1

## What This Extension Does

PhoenixBox is a multi-container browser extension for security testing and penetration testing workflows. It is based on Mozilla's Multi-Account Containers and adds:

- Per-container proxy configuration (HTTP, HTTPS, SOCKS4, SOCKS5)
- A global proxy toggle for routing all container traffic through Burp Suite
- Burp Suite highlighting: when paired with the companion Burp extension, while the user has highlighting switched on, each container with an open tab gets its own proxy listener in Burp, so Burp colours and names requests by the listener they arrive on, and requests are not modified. When not paired (an older Burp extension), containers carry an `X-MAC-Container-Color` header instead (see **Burp Highlighter connection**)
- Per-container User-Agent overrides using a curated list from a public CDN
- Optional Mozilla VPN integration via native messaging
- An on-demand endpoint extractor that lists URL paths found in the current page's source (see **Content Script**)

The extension is open source under MPL-2.0:
https://github.com/avihayf/PhoenixBox

---

## Permission Justification

### `<all_urls>` + `webRequest` + `webRequestBlocking`

These three permissions work together and are essential for two core features:

1. **Proxy routing** — The extension uses `browser.proxy.onRequest` (optional `proxy` permission) and `browser.webRequest.onBeforeRequest` to intercept navigation requests and re-open them in the correct container. This must work on any URL the user visits during a security test. A blocking `webRequest.onAuthRequired` listener answers **proxy** authentication challenges (`isProxy` only) with the credentials the user configured for that proxy; it never answers a website's own authentication.

2. **Header modification** — via `webRequest.onBeforeSendHeaders`, and only when the user asks for it:
   - a **User-Agent override** replaces the `User-Agent` header;
   - **legacy Burp highlighting** (highlighting on, but not paired with the new Burp extension) adds `X-MAC-Container-Color`, holding just the container's colour, to container requests that go through an HTTP proxy. The Burp extension strips it.

   This must apply to all URLs because the user may be testing any target site. No other header is added or changed.

The content script is injected on `<all_urls>` at `document_idle`. It reads page content only when the user explicitly runs the endpoint extractor — see **Content Script** below for exactly what it reads and where the results go.

### `cookies`

Required for Firefox to allow the extension to create and manage tabs tied to specific container cookie stores (`cookieStoreId`). Without this permission Firefox does not permit the extension to open URLs in specific container sessions.

The extension also calls `browser.cookies.getAll` and `browser.cookies.remove` for one user-initiated action: **Reset cookies** for a site in the site-assignment editor. It enumerates cookies for that hostname and its parent/sub-domains, scoped to the one container's `storeId`, and removes them. Cookies are never read for any other purpose, stored, or transmitted.

### `contextualIdentities`

Core functionality — creating, updating, querying, and deleting Firefox containers.

### `tabs`

Required to create tabs in specific containers, query which tabs belong to which container, move tabs between windows, and manage hidden/shown tab state.

### `storage` + `unlimitedStorage`

All configuration (container assignments, proxy presets, theme preference, hidden-tab lists) is stored locally via `browser.storage.local`. `unlimitedStorage` marks that storage as persistent, so Firefox will not evict a user's container assignments and hidden tabs under disk pressure.

### `contextMenus`

Adds right-click options: "Always open this site in [container]", "Hide this container", "Move tabs to a new window".

### Optional: `bookmarks`

Only requested when the user interacts with the bookmark context menu feature. Adds "Open bookmark in container" options.

### Optional: `browsingData`

Requested at the moment the user clicks **Reset cookies** for a site, or **Clear container storage** (which asks for a second click to confirm). Both are scoped to a single container (`cookieStoreId`); the former also to one site. Clear container storage removes that container's cookies, localStorage, IndexedDB and service workers.

### Optional: `proxy`

Only requested when the user enables the global proxy toggle or configures per-container proxies. Registers a `proxy.onRequest` listener.

### Optional: `nativeMessaging`

Only requested when the user expands the Mozilla VPN section in the container editor. Connects to the `mozillavpn` native messaging host (the official Mozilla VPN desktop client). No other native hosts are contacted.

---

## External Network Connections

### jsDelivr CDN (User-Agent list)

The extension fetches User-Agent string lists from:

```
https://cdn.jsdelivr.net/gh/microlinkhq/top-user-agents@e1dad9fe.../src/index.json
https://cdn.jsdelivr.net/gh/microlinkhq/top-user-agents@e1dad9fe.../src/desktop.json
https://cdn.jsdelivr.net/gh/microlinkhq/top-user-agents@e1dad9fe.../src/mobile.json
```

Key security details:
- The commit hash is **pinned** (`e1dad9fe2c6255198fff142e36aaddc5b5adc0d2`) — this is not a rolling `@latest` reference
- The data is a simple JSON array of UA strings; each string is validated (must be a non-empty string under 1024 characters)
- Results are cached locally for 7 days
- The fetch is **lazy** — it only occurs when the user actively enables the User-Agent override feature, not on every startup
- No browsing data, container configuration, or user identifiers are transmitted

This is the only extension-initiated public data fetch; optional browser-managed Firefox Sync is described below. The CSP limits `connect-src` to `https://cdn.jsdelivr.net` and the Burp Highlighter's control ports (below).

### Burp Highlighter connection (user-configured, local)

Only when the user has switched highlighting on, or pressed Connect, the background page looks for the companion Burp extension on the host of the user's own Burp proxy preset (normally `127.0.0.1`).
- **Discovery:** `POST /v1/hello` to ports 8079–8099.
- **Pairing:** `POST /v1/pair` with a random per-profile client ID. The user must approve it in Burp, which then returns a token.
- **Syncing:** `POST /v1/sync` with the token in an `Authorization` header. The body lists the containers with open tabs (ID, name, colour), and the reply says which proxy listener each got.

Nothing is sent anywhere other than the user's Burp host. Each container's browsing traffic is then sent, through `proxy.onRequest`, to the listener address that Burp reported for it, on that same host; this changes only which Burp port receives the request, never the request itself.

Highlighter 2.1.0 binds its HTTP control port (8079–8099) only to loopback, even when Burp’s proxy listens on a LAN interface. Direct pairing requires Firefox and Burp on the same machine. If the proxy preset uses a LAN address, the user can paste Burp’s manual loopback pairing string into PhoenixBox. Firefox retains compatibility with older 2.0.0 companions and configured control addresses, so the CSP still allows exactly `http://*:8079` … `http://*:8099`.

### Optional Firefox Sync

Firefox Sync is off until the user enables it in PhoenixBox. Supported container and site-assignment configuration then uses `browser.storage.sync` through the user’s Mozilla account. Proxy passwords and Highlighter pairing tokens are never synced. There is no developer-operated sync service.

### Developer services

- No analytics or telemetry
- No phoning home to developer servers
- `data_collection_permissions.required` is set to `["none"]`

---

## CSP Notes

```
default-src 'self'; script-src 'self'; style-src 'self'; connect-src https://cdn.jsdelivr.net http://*:8079 http://*:8080 … http://*:8099; object-src 'none';
```

- `connect-src https://cdn.jsdelivr.net` is the narrowest origin-level scope CSP allows (path restrictions are not supported in CSP `connect-src` directives). The actual URLs are further restricted in code via pinned commit hash.
- `http://*:8079` … `http://*:8099` (21 explicit ports) covers configured Burp Highlighter control addresses, including compatibility with older companions; Highlighter 2.1.0 itself binds only to loopback. Only the host of the user's own Burp proxy preset is ever probed, and once paired only the paired address (or the one from a pasted pairing string) is contacted.

---

## Content Script

The content script (`js/content-script.js`, ~120 lines, `document_idle`) only acts on `runtime.onMessage` from the extension's own background page (`sender.id === browser.runtime.id`). It does two things:

1. **Notification toast** — shows a brief slide-down message (e.g. "Successfully assigned site to always open in this container"). It is built inside a closed shadow root with `createElement`/`textContent` and styled through CSSOM — no stylesheet is injected into pages, and never `innerHTML`.
2. **Endpoint extraction** — only when the user explicitly clicks **Extract Endpoints** in the page-action popup (the icon in the address bar). It reads that page's HTML source (`document.documentElement.outerHTML`) and the text of its inline `<script>` elements, and returns the quoted URL paths it finds (e.g. `/api/v1/users`). Nothing else is extracted — no form values, cookies, or credentials.

Extraction results are stored only in `browser.storage.local` so the results tab survives a reload, capped at the five most recent scans, and deleted at every browser startup. They are never transmitted anywhere. The content script does not modify page content.

---

## Known web-ext Lint Warnings

`web-ext lint` reports two `UNSAFE_VAR_ASSIGNMENT` warnings for `innerHTML` in `popup/assets/index-*.js`. These originate entirely from React 18's DOM renderer (react-dom, minified into the bundle by Vite): its `setInnerHTML` helper, which only runs for the `dangerouslySetInnerHTML` prop, and the constant `<script></script>` placeholder it creates when rendering a `<script>` element. The extension never uses `dangerouslySetInnerHTML` or renders a `<script>`, so neither path receives dynamic data. No extension-authored code writes to `innerHTML`. The legacy background scripts and content script use `innerText`, `textContent`, and `createElement` exclusively.

---

## Build Instructions

### Environment Requirements

- **OS**: macOS or Linux (the npm scripts use POSIX shell syntax)
- **Node.js**: 22.18 or later, below 25 (tested with 22.x and 24.x) — https://nodejs.org
- **npm**: verified with **12.0.2**; dependencies are pinned by `package-lock.json`
- **Verified release environment**: macOS ARM64, Node **24.19.0**, npm **12.0.2** (different from Mozilla’s default reviewer environment). See `README-REVIEWERS.md`.

### Steps

```bash
# 1. Install the exact locked dependency tree
npm ci

# 2. Build the extension (outputs zip to web-ext-artifacts/)
npm run build

# 3. Run type-check, linters and unit tests (optional verification)
npm test
```

The built extension will be in `dist/` and the packaged zip in `web-ext-artifacts/phoenixbox-3.1.1.zip`.

The matching source ZIP is `web-ext-artifacts/phoenixbox-3.1.1-source.zip`. It is generated by `npm run package:source` from the current working files, not from committed `HEAD`. No developer credentials are required for the build.

### Functional verification

- Install the Firefox build, open Attacker and Victim container tabs, and verify their sessions remain separate.
- Proxying, User-Agent overrides, Firefox Sync, and Burp highlighting are opt-in. Base container functions do not require an external account or Burp.
- For the optional integration, load `PhoenixBoxHighlighter.jar` **2.1.0** in Burp, select PhoenixBox’s Burp proxy preset, turn on Highlighter, and approve pairing in Burp. Browse in a marked container and verify its name and color in HTTP history.
- For WebSocket messages, establish a new connection after loading the JAR and check text/binary traffic in both directions under Proxy → WebSockets history. The JAR is a separate companion download, not part of the Firefox extension ZIP.

### What the build does

The React popup (`src/popup-ui/`) is compiled by Vite into `dist/popup/`. The build script (`scripts/build-extension.mjs`) then copies all legacy JS, CSS, images, fonts, and locales alongside the Vite output into `dist/`, copies `manifest.json`, and `web-ext build` packages the final XPI.

---

## Relationship to Multi-Account Containers

PhoenixBox is based on Mozilla's [Multi-Account Containers](https://github.com/mozilla/multi-account-containers) (MPL-2.0). It retains the core container management, site assignment, and tab routing logic, and adds security-testing-specific features (proxy management, Burp Suite integration, User-Agent spoofing, security-profile containers). The popup UI has been rewritten in React/TypeScript.
