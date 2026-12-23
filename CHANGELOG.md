# Changelog

All notable changes to PhoenixBox are recorded here.

## 4.0.0 (unreleased)

- Restrict discovery, pairing and sync to loopback ports 8079–8099 and reject redirects. Proxy listeners can still use configured LAN addresses.
- Burp highlighting now requires pairing. PhoenixBox identifies containers through dedicated proxy listeners and never adds container headers, even while disconnected. Existing proxy rules and User-Agent overrides continue to work independently.
- Upgrade both extensions before pairing again. PhoenixBox 4.0.0 and later require [PhoenixBox – Firefox Container Proxy Integration 3.0.0](https://github.com/avihayf/PhoenixBox-Highlighter/releases/tag/v3.0.0) or later. Protocol 2 requires a new pairing. For manual pairing, copy a fresh `phx2:` string from Burp.

## 3.1.1 — 2026-11-07

- Reset site cookies across cookie paths and storage partitions within the selected container, including applicable parent-domain cookies.
- Keep deliberate direct routes direct when a native Firefox proxy is configured; preserve native proxy settings while PhoenixBox proxying is inactive.
- Apply container User-Agent overrides and legacy highlighting to container requests without a tab, including service workers.
- Initialize stable container IDs immediately so new site assignments are included in Firefox Sync backups.
- Recognize IPv6 Burp presets when selecting the paired container listener.
- Package matching AMO sources from the working tree, including current fixes, with reproducible build instructions.
- Correct the Mozilla Add-ons listing links. The Download button now points to published [Highlighter 2.1.0](https://github.com/avihayf/PhoenixBox-Highlighter/releases/tag/v2.1.0), which adds WebSocket message highlighting and secures the control endpoint with loopback-only binding and bounded connections.

## 3.1.0

### Burp Suite integration
- **Highlighting no longer touches your requests** with **Phoenix Highlighter v2.0.0 or later**. Turn on the Highlighter tile and every container with an open tab gets its own Burp proxy listener; Burp colours its traffic and notes the container name by the listener it arrives on. Several tabs share one listener, and a container keeps it for 15 seconds after its last tab closes, so reopening a tab doesn't disturb Burp.
- **Automatic pairing.** PhoenixBox finds the Highlighter in Burp and asks to pair; click **Allow** once in Burp's PhoenixBox tab. A manual pairing string remains as a fallback. A dot on the Highlighter tile shows the connection at a glance (green connected, amber connecting or legacy, red failed), with the details on hover; a container's page shows its listener, or why it has none.
- **Still works with Phoenix Highlighter v1.x.** Not paired, containers send only the `X-MAC-Container-Color` header, as before, and the name is never sent. The Highlighter strips it; with none loaded, it reaches the site.
- Listeners use free ports from 18080 on the Burp preset's IP and never take a port another program holds. A container keeps its port, and can be pinned to an exact address, including a listener you built in Burp.
- The Highlighter tile is now the on/off switch (its gear opens pairing); if you had highlighting on in 3.0 it stays on. The JAR-version confirmation and the preset's "Turn on the Highlighter" option are gone.

### Proxy
- Authenticated global proxies now work in the session they are configured. The password was being discarded moments after it was entered.
- HTTP and HTTPS proxy credentials are now used. Previously only SOCKS proxies received them, and Firefox showed its own login prompt.
- Service-worker requests and other requests without a tab are routed through the container's proxy instead of going direct.
- Re-granting the proxy permission, or deleting a promoted container, no longer leaves the proxy shown as on while traffic goes direct.
- Passwords are never written to disk, including partially typed ones.
- Proxy URLs accept `socks5://`, `socks5h://`, IPv6 hosts and explicit ports 80/443; percent-encoded credentials are decoded.
- Presets are no longer treated as Mozilla VPN proxies, and the container view shows the proxy the container actually uses.

### Containers
- **Hide** and **Move tabs to a new window** now act on the container's tabs in every window. Un-hiding restores every hidden tab. Tabs that cannot be reopened (`file://`, `view-source:`) are left open instead of being lost.
- Hiding a container while it is being un-hidden no longer loses tabs.
- Your container colours, icons and names are no longer reset. The security-profile defaults apply once, to a fresh profile.
- Deleting a container also removes its proxy promotion, User-Agent, icon and keyboard shortcut.
- **Clear container storage** asks for confirmation and reports whether it worked. It now also clears IndexedDB and service workers.
- Navigating to an assigned site from a background window no longer loses the page.

### Sync
- Container changes are backed up again; they were failing whenever sync was on.
- Deleted proxy presets stay deleted across devices.
- Two synced devices no longer trigger each other's backups indefinitely.

### Interface
- The page-action popup can be used from the keyboard; dialogs close with Escape and have accessible labels.
- The options-page theme menu now applies to every PhoenixBox page.
- User-Agent labels correctly identify Android, iOS/iPadOS and Opera; clearing an override turns the feature off.
- Endpoint extraction says when a page could not be scanned, instead of reporting zero endpoints.
- Sites can no longer detect PhoenixBox through an injected stylesheet.

### Performance and size
- The extension package is 1.5 MB, down from 11.4 MB.
- The popup no longer polls every three seconds, and no longer rewrites your containers each time it opens.
- Fewer whole-storage reads, a proxy fast path when no proxy is configured, and the context menu is rebuilt only for the tab on screen.

### Permissions
- Removed `activeTab`, which was redundant.
