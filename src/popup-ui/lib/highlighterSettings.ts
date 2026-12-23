// Highlighting requires a paired Burp listener for the container.
// The background side lives in src/js/background/highlighterSync.js. Keep the
// keys and parsers here in sync with src/js/shared/highlighterSyncHelpers.js;
// test/highlighter-settings.test.mjs pins them together.

export const PROTOCOL = 2;
export const CONTROL_PORT_FIRST = 8079;
export const CONTROL_PORT_LAST = 8099;

/** The Highlighter tile's on/off switch. */
export const ENABLED_KEY = "highlighterEnabled";
export const PINS_KEY = "highlighterPins";
export const PAIRING_KEY = "highlighterPairing";
export const STATUS_KEY = "highlighterStatus";
/** Written by the Connect button: the background looks for the Highlighter now. */
export const CONNECT_REQUEST_KEY = "highlighterConnectRequest";
/** Set by Unpair, cleared by Connect: stops PhoenixBox pairing again on its own. */
export const AUTO_PAIR_PAUSED_KEY = "highlighterAutoPairPaused";

/** Companion release for PhoenixBox 4.0.0. */
export const HIGHLIGHTER_DOWNLOAD_URL =
  "https://github.com/avihayf/PhoenixBox-Highlighter/releases/download/v3.0.0/PhoenixBoxHighlighter-3.0.0.jar";

export interface HighlighterPairing {
  protocol: typeof PROTOCOL;
  host: string;
  port: number;
  token: string;
}

/** Written by the background after every sync attempt. */
export interface HighlighterStatus {
  state: "off" | "unpaired" | "searching" | "awaiting" | "denied" | "connected" | "error";
  message?: string;
  jar?: string | null;
  /** cookieStoreId -> "ip:port" the container's traffic is going to. */
  addresses?: Record<string, string>;
  /** cookieStoreId -> why it has no listener. */
  errors?: Record<string, string>;
}

export interface Address {
  host: string;
  port: number;
}

// Accept canonical IPv4 octets only. URL parsers can reinterpret short or octal forms.
function loopbackHost(host: unknown): string | null {
  if (typeof host !== "string") return null;
  if (host.toLowerCase() === "localhost") return "127.0.0.1";
  if (host === "::1" || /^(?:0{1,4}:){7}0{0,3}1$/.test(host)) return "::1";
  const parts = host.split(".");
  if (parts.length !== 4 || parts[0] !== "127") return null;
  return parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255) ? host : null;
}

function controlAddress(host: unknown, port: unknown): Address | null {
  const local = loopbackHost(host);
  if (!local || typeof port !== "number" || !Number.isInteger(port) || port < CONTROL_PORT_FIRST || port > CONTROL_PORT_LAST) return null;
  return { host: local, port };
}

export function parseAddress(value: unknown): Address | null {
  if (typeof value !== "string") return null;
  const match = /^(?:\[([0-9a-fA-F:.]+)\]|([^\s:[\]]+)):(\d{1,5})$/.exec(value.trim());
  if (!match) return null;
  const port = Number(match[3]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  let host = (match[1] || match[2]).toLowerCase();
  if (host === "localhost") host = "127.0.0.1";
  return { host, port };
}

export function formatAddress(address: Address): string {
  const host = address.host.includes(":") ? `[${address.host}]` : address.host;
  return `${host}:${address.port}`;
}

/** Reads the "phx2:<host>:<port>:<token>" string from Burp's PhoenixBox tab. */
export function parsePairingString(value: unknown): HighlighterPairing | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("phx2:")) return null;

  const lastColon = trimmed.lastIndexOf(":");
  const token = trimmed.slice(lastColon + 1);
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null;

  const address = parseAddress(trimmed.slice("phx2:".length, lastColon));
  const local = controlAddress(address?.host, address?.port);
  return local ? { protocol: PROTOCOL, ...local, token } : null;
}

export function isPaired(pairing: unknown): pairing is HighlighterPairing {
  if (!pairing || typeof pairing !== "object") return false;
  const p = pairing as Record<string, unknown>;
  return p.protocol === PROTOCOL && !!controlAddress(p.host, p.port) &&
    typeof p.token === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(p.token);
}

/** One line for the popup's Highlighter tile and modal. */
export function describeStatus(status: HighlighterStatus | null | undefined, paired: boolean, enabled = true): string {
  const state = status?.state;
  if (!enabled) {
    return paired
      ? "Off. Turn the Highlighter on to give every open container its own Burp listener."
      : "Off. Turn the Highlighter on, or press Connect, to find PhoenixBox in Burp.";
  }
  if (paired && state === "connected") {
    const count = Object.keys(status?.addresses || {}).length;
    const jar = status?.jar ? ` v${status.jar}` : "";
    return `Connected to Highlighter${jar} · ${count} listener${count === 1 ? "" : "s"}`;
  }
  // Just switched on: nothing has been tried yet, so nothing has failed.
  if (paired && (!state || state === "off")) return "Connecting to the Highlighter…";
  if (paired) return status?.message || "Can't reach the Highlighter";

  switch (state) {
  case "searching":
    return "Looking for PhoenixBox in Burp…";
  case "awaiting":
    return status?.message || "Click Allow in Burp's PhoenixBox tab to pair PhoenixBox.";
  case "denied":
    return "Pairing was denied in Burp. Press Connect to ask again.";
  case "error":
    return status?.message || "Pairing failed. Press Connect to retry.";
  default:
    return "Not paired. Press Connect to find PhoenixBox in Burp.";
  }
}

/**
 * The Highlighter tile's status dot: null while switched off, "ok" when
 * paired and connected, "bad" when it failed or was denied, and "pending"
 * otherwise (connecting or waiting for approval).
 */
export function statusTone(
  status: HighlighterStatus | null | undefined, paired: boolean, enabled: boolean,
): "ok" | "pending" | "bad" | null {
  if (!enabled) return null;
  const state = status?.state;
  if (paired && state === "connected") return "ok";
  if (state === "error" || state === "denied") return "bad";
  return "pending";
}
