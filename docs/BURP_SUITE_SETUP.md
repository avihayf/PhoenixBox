# Burp Suite Integration Setup

PhoenixBox 4.0 requires pairing to label HTTP and WebSocket history. The Burp extension identifies each container by its dedicated proxy listener. PhoenixBox never adds container identification headers to requests.

Without pairing, traffic follows your normal proxy rules and automatic container labels are unavailable.

**Upgrading from a previous major version?** Update both extensions, then open the **Highlighter** settings and press **Connect**. Approve the new request in Burp. Protocol 2 requires a fresh pairing. For manual setup, copy a new string beginning with `phx2:`.

## Requirements

- **PhoenixBox 4.0.0 or later** in Firefox.
- **PhoenixBox – Firefox Container Proxy Integration 3.0.0 or later** in Burp Suite.
- Firefox traffic going through Burp, normally with PhoenixBox's **Burp Suite** proxy preset (`http://127.0.0.1:8080`).

## Setup

### 1. Load the Burp extension

1. Download `PhoenixBoxHighlighter-3.0.0.jar` from the [3.0.0 release](https://github.com/avihayf/PhoenixBox-Highlighter/releases/tag/v3.0.0).
2. In Burp, open **Extensions** → **Installed** → **Add**.
3. Set **Extension type** to **Java**, choose the JAR, and click **Next**.
4. Burp now has a **PhoenixBox** tab.

### 2. Turn on the Highlighter, and allow pairing

1. Select the **Burp Suite** proxy preset in PhoenixBox.
2. Turn on the **Highlighter** tile in the Burp / Proxy section. Its gear opens the pairing window.
3. PhoenixBox finds the Highlighter on your Burp host and asks to pair. Open Burp's **PhoenixBox** tab: the request is at the top, with the requesting extension's origin. Click **Allow**.
4. The pairing window says *Connected to Highlighter v3.0.0*, with one listener per open container.

Burp pairs with one Firefox profile at a time. Allowing a new profile replaces the previous pairing. **Unpair** in Burp stops highlighting and lets Firefox ask again. **Unpair** in Firefox pauses pairing until you press **Connect**.

Run Firefox and Burp on the same machine. Discovery uses the Burp preset’s loopback address or `127.0.0.1` for a LAN preset. If discovery fails, copy a fresh **manual pairing string** (`phx2:<host>:<port>:<token>`) from Burp’s **PhoenixBox** tab into **Highlighter → Pair manually**. Control requests stay on loopback ports 8079–8099 and reject redirects. Use **Reset pairing code** in Burp to revoke a manual code or **Unpair** to revoke an automatic pairing. Either action generates a new manual code.

Burp's **PhoenixBox** tab lists each open container and its listener. A container's listener opens with its first tab and closes 15 seconds after its last one. Turning the Highlighter off closes them all at once.

Use **Promote** to select a container, browse in it and open **Proxy → HTTP history**. The **Notes** column shows the container name. Establish a new WebSocket connection to see its messages labelled in **Proxy → WebSockets history**.

## How It Works

```mermaid
sequenceDiagram
    participant PB as PhoenixBox
    participant Jar as PhoenixBox<br/>(in Burp)
    participant Target as Target Server

    PB->>Jar: Open containers (pairing token)
    Note over Jar: Opens a listener per container,<br/>e.g. Work → 127.0.0.1:18080
    Jar->>PB: Container → listener address
    PB->>Jar: Work's traffic, sent to 127.0.0.1:18080
    Note over Jar: Arrived on Work's listener:<br/>highlight red, note "Work"
    Jar->>Target: The request, unchanged
```

- PhoenixBox re-sends the full list of open containers whenever it changes, and every 10 seconds.
- **Why the 15-second grace:** each time the set of listeners changes, Burp recreates all of its listeners, your own included. Keeping a closed container's listener for 15 seconds means a quick reopen, or closing and reopening a window, doesn't make Burp do that twice. Opening many tabs at once (a restored session) changes the listeners in one go.
- **Closing Firefox's last window** closes the container listeners 15 seconds later, leaving only your own (e.g. `127.0.0.1:8080`). If Firefox quits or crashes, Burp closes them after 30 seconds without a check-in.
- After Burp or the Highlighter restarts, PhoenixBox reconnects within about 5 seconds. The listeners reappear on the same ports.
- A container's very first request can arrive before Burp has opened its listener. PhoenixBox waits up to 1.5 seconds for it; after that, the request goes to the preset listener, not highlighted.
- PhoenixBox routes a container to its listener only after Burp confirms the listener is up. Otherwise the container's traffic goes to the preset listener as usual, just not highlighted.
- **Promote still decides what reaches Burp.** The Highlighter only chooses which listener a container's Burp traffic arrives on. A container that isn't routed to Burp doesn't show up there, though it still has a listener while it is open.

## Listener Addresses

By default a container's listener uses the **Burp preset's IP**, with the first free port from **18080** upward. The Highlighter never uses:

- the Burp preset's own address,
- any listener already set up in Burp (one on *all interfaces* covers that port on every IP),
- its own control port (8079–8099),
- a port another program already holds, e.g. a dev server on `127.0.0.1:18080`. The Highlighter checks this before opening a listener.

A container keeps its address and gets the same one back the next time it opens, if it's still free.

### Pinning a container to an address

With the Highlighter on, open a container in PhoenixBox and enter an address under **Burp Listener**, e.g. `192.168.10.5:8080`. Clear it to go back to automatic.

- If you already made a listener at that address in Burp, perhaps with invisible proxying or a custom certificate, the Highlighter **uses it as-is and never changes or removes it**.
- Otherwise the Highlighter creates it. The IP must belong to the machine Burp runs on.
- If the address can't be used, the container shows why and isn't routed there. A pin never silently falls back.

**Remote proxies:** A remote Burp proxy can still route traffic. Direct pairing with the 3.0.0 companion requires a local Burp instance because its control server accepts only loopback connections.

## Color Mapping

| Container colour | Burp highlight |
|------------------|----------------|
| Blue             | Blue           |
| Turquoise        | Cyan           |
| Green            | Green          |
| Yellow           | Yellow         |
| Orange           | Orange         |
| Red              | Red            |
| Pink             | Pink           |
| Purple           | Magenta        |

Firefox's ninth colour, *toolbar*, has no Burp equivalent: such a container still gets a listener and a note, but no highlight.

## Troubleshooting

**PhoenixBox cannot find the companion**

- Check that Burp is running on the same machine and the companion is enabled under **Extensions → Installed**. Look for the **PhoenixBox** tab.
- Check that Burp’s control server is listening on the loopback address used for discovery. Use manual pairing if it listens on a different loopback address.
- Press **Connect** in the Highlighter window to look again right away.
- If the PhoenixBox tab says the control server isn't running, ports 8079–8099 are all taken on that IP. Use **Pair manually** once it's running.

**"Pairing was denied in Burp"**
- Press **Connect** to ask again, and click **Allow** this time.

**A container isn't highlighted**
- Is its traffic going to Burp at all? The Burp preset must be the proxy in use, and if you promote containers, this one must be promoted.
- Is the Highlighter tile on? Open the container: **Burp Listener** shows its address, or an error saying why it has none (e.g. a pinned address is in use).
- Check the container's row in Burp's **PhoenixBox** tab.

**A dev server says its port is in use**
- Burp may be holding it for a container listener. Automatic listeners start at 18080 to avoid common dev ports; pin the container elsewhere, or start the dev server first. The Highlighter skips ports that are already taken.

## Source Code

The Burp extension source code is available in the [PhoenixBox-Highlighter repository](https://github.com/avihayf/PhoenixBox-Highlighter).

## License

This guide and the Burp extension are part of PhoenixBox, licensed under MPL-2.0.
