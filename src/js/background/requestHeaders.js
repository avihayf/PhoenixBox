/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Applies per-container User-Agent settings before the global override.
 *
 * The request's container is served from a tab cache kept in sync with the
 * tabs events, so the common path resolves synchronously with no API
 * round-trip per request.
 *
 * This file owns the browser I/O and the caches; every decision it makes is
 * delegated to the pure helpers in shared/requestHeaderHelpers.js, which are
 * unit-tested.
 */

const H = PhoenixBoxRequestHeaderHelpers;
const HSH = PhoenixBoxHighlighterSyncHelpers;

const GLOBAL_UA_ENABLED_KEY = "globalUserAgentEnabled";
const GLOBAL_UA_KEY = "globalUserAgent";
const CONTAINER_UAS_KEY = "containerUserAgents";

const requestHeaders = {
  userAgentEnabled: false,
  globalUserAgent: null,
  containerUserAgents: {},

  /** @type {Map<number, string>} tabId -> cookieStoreId */
  _tabCookieStores: new Map(),
  _listening: false,
  _boundHandler: null,

  async init() {
    this._boundHandler = this._handleRequest.bind(this);

    const stored = await browser.storage.local.get({
      [GLOBAL_UA_ENABLED_KEY]: false,
      [GLOBAL_UA_KEY]: null,
      [CONTAINER_UAS_KEY]: {},
    });

    this.userAgentEnabled = !!stored[GLOBAL_UA_ENABLED_KEY];
    this.globalUserAgent = stored[GLOBAL_UA_KEY];
    this.containerUserAgents = stored[CONTAINER_UAS_KEY] || {};

    this._watchTabs();

    // Register before priming the tab cache: a cache miss only costs an async
    // lookup for that request, whereas waiting would let requests made during
    // startup slip through unmodified.
    this._applyListener();
    this._watchSettings();

    await this._primeTabCache();
  },

  // Registered before the tab cache is primed so a settings change made during
  // startup isn't dropped. Only mutates plain fields, so it is safe this early.
  _watchSettings() {
    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;

      if (GLOBAL_UA_ENABLED_KEY in changes) {
        this.userAgentEnabled = !!changes[GLOBAL_UA_ENABLED_KEY].newValue;
      }
      if (GLOBAL_UA_KEY in changes) {
        this.globalUserAgent = changes[GLOBAL_UA_KEY].newValue;
      }
      if (CONTAINER_UAS_KEY in changes) {
        this.containerUserAgents = changes[CONTAINER_UAS_KEY].newValue || {};
      }

      this._applyListener();
    });
  },

  _applyListener() {
    const shouldListen = H.shouldListen(this);
    if (shouldListen && !this._listening) {
      browser.webRequest.onBeforeSendHeaders.addListener(
        this._boundHandler,
        { urls: ["<all_urls>"] },
        ["blocking", "requestHeaders"]
      );
      this._listening = true;
    } else if (!shouldListen && this._listening) {
      browser.webRequest.onBeforeSendHeaders.removeListener(this._boundHandler);
      this._listening = false;
    }
  },

  async _primeTabCache() {
    try {
      const tabs = await browser.tabs.query({});
      for (const tab of tabs) {
        if (tab.cookieStoreId) {
          this._tabCookieStores.set(tab.id, tab.cookieStoreId);
        }
      }
    } catch (e) {
      // Falling back to a per-request tabs.get is slower but still correct.
      LOG.warn("requestHeaders: could not prime tab cache", e);
    }
  },

  _watchTabs() {
    browser.tabs.onCreated.addListener((tab) => {
      if (tab && tab.cookieStoreId) {
        this._tabCookieStores.set(tab.id, tab.cookieStoreId);
      }
    });

    browser.tabs.onRemoved.addListener((tabId) => {
      this._tabCookieStores.delete(tabId);
    });

    if (browser.tabs.onReplaced) {
      browser.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
        // The replacement tab keeps the container, but re-resolve lazily
        // rather than assume it.
        this._tabCookieStores.delete(removedTabId);
        this._tabCookieStores.delete(addedTabId);
      });
    }
  },

  _buildHeaders(details, cookieStoreId) {
    return H.buildRequestHeaders(details.requestHeaders, H.resolveUserAgent(cookieStoreId, this));
  },

  _handleRequest(details) {
    // Workers can have a container without a tab. Keep unrelated browser and
    // extension background traffic alone, but honor explicit container metadata.
    const hasTab = typeof details.tabId === "number" && details.tabId >= 0;
    if (!hasTab && !HSH.isHighlightable(details.cookieStoreId)) {
      return {};
    }
    if (!H.isSupportedScheme(details.url)) {
      return {};
    }

    const cookieStoreId =
      details.cookieStoreId || this._tabCookieStores.get(details.tabId);

    // Nothing cached for this tab yet: resolve it asynchronously this once.
    if (!cookieStoreId) {
      return this._handleRequestAsync(details);
    }

    return this._buildHeaders(details, cookieStoreId);
  },

  async _handleRequestAsync(details) {
    let cookieStoreId;
    try {
      const tab = await browser.tabs.get(details.tabId);
      cookieStoreId = tab.cookieStoreId;
    } catch {
      // Tab may have been closed or is otherwise inaccessible.
      return {};
    }
    if (!cookieStoreId) return {};
    this._tabCookieStores.set(details.tabId, cookieStoreId);

    return this._buildHeaders(details, cookieStoreId);
  },
};

requestHeaders.init().catch((e) => LOG.error("requestHeaders: init failed", e));
