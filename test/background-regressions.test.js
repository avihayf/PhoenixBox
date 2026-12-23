const { expect } = require("chai");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

function storage(data = {}) {
  return {
    async get(keys) {
      if (!keys) return structuredClone(data);
      if (typeof keys === "string") keys = [keys];
      if (Array.isArray(keys)) {
        return structuredClone(Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, data[key]])));
      }
      return structuredClone({ ...keys, ...Object.fromEntries(Object.keys(keys).filter((key) => key in data).map((key) => [key, data[key]])) });
    },
    async set(patch) { Object.assign(data, structuredClone(patch)); },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
    },
  };
}

function background(extra = {}) {
  const context = vm.createContext({
    URL, crypto: webcrypto, structuredClone,
    LOG: { warn() {}, error() {} },
    browser: { storage: { local: storage(), sync: storage() }, runtime: { getURL: () => "moz-extension://phoenix/" } },
    ...extra,
  });
  context.window = context;
  for (const name of ["reviewHelpers", "requestHeaderHelpers", "highlighterSyncHelpers"]) {
    vm.runInContext(readFileSync(join(__dirname, `../src/js/shared/${name}.js`), "utf8"), context);
  }
  return context;
}

function load(context, name, init) {
  const source = readFileSync(join(__dirname, `../src/js/background/${name}.js`), "utf8");
  vm.runInContext(source.replace(init, ""), context);
  return vm.runInContext(name, context);
}

describe("background browser boundaries", () => {
  describe("site cookie reset", () => {
    it("removes parent/path/partition cookies but preserves unrelated cookies and stores", async () => {
      const storeId = "firefox-container-2";
      const cookie = (domain, path, name, extra = {}) => ({
        domain, path, name, secure: true, storeId, firstPartyDomain: "", partitionKey: null, ...extra,
      });
      let jar = [
        cookie("app.example.test", "/", "normal"),
        cookie(".example.test", "/admin", "parentSession"),
        cookie("auth.app.example.test", "/", "session", { partitionKey: { topLevelSite: "https://one.test" } }),
        cookie("auth.app.example.test", "/", "session", { partitionKey: { topLevelSite: "https://two.test" } }),
        cookie("auth.app.example.test", "/", "session", { firstPartyDomain: "one.test" }),
        cookie("auth.app.example.test", "/", "session", { firstPartyDomain: "two.test" }),
        cookie("example.test", "/admin", "parentHostOnly", { hostOnly: true }),
        cookie("other.example.test", "/", "sibling"),
        cookie("notapp.example.test", "/", "similar"),
        cookie("app.example.test", "/", "otherContainer", { storeId: "firefox-container-3" }),
      ];
      const context = background();
      context.browser.browsingData = {
        async removeCookies({ cookieStoreId, hostnames }) {
          jar = jar.filter((c) => c.storeId !== cookieStoreId || !hostnames.includes(c.domain.replace(/^\./, "")));
        },
      };
      context.browser.cookies = {
        async getAll(query) {
          return jar.filter((c) => {
            if (c.storeId !== query.storeId || (!query.partitionKey && c.partitionKey)) return false;
            const domain = c.domain.replace(/^\./, "");
            if (query.domain && domain !== query.domain && !domain.endsWith(`.${query.domain}`)) return false;
            if (query.url) {
              const url = new URL(query.url);
              if (domain !== url.hostname && !(c.domain.startsWith(".") && url.hostname.endsWith(`.${domain}`))) return false;
              if (url.pathname !== c.path && !url.pathname.startsWith(c.path.endsWith("/") ? c.path : `${c.path}/`)) return false;
            }
            return true;
          });
        },
        async remove(query) {
          const url = new URL(query.url);
          jar = jar.filter((c) => !(c.storeId === query.storeId && c.name === query.name &&
            c.domain.replace(/^\./, "") === url.hostname && c.path === url.pathname &&
            c.firstPartyDomain === query.firstPartyDomain &&
            JSON.stringify(c.partitionKey) === JSON.stringify(query.partitionKey)));
        },
      };
      const manager = load(context, "assignManager", "assignManager.init();");
      expect(await manager._resetCookiesForSite("app.example.test:8443", storeId)).to.equal(true);
      expect(jar.map((c) => c.name)).to.deep.equal(["parentHostOnly", "sibling", "similar", "otherContainer"]);
    });
  });

  describe("explicit direct routing", () => {
    function routing() {
      const context = background({
        proxifiedContainers: { hasAnyCached: () => false, retrieve: async () => null },
        highlighterSync: { route: async (_id, proxy) => proxy },
      });
      const manager = load(context, "assignManager", "assignManager.init();");
      return { context, manager, request: { cookieStoreId: "firefox-container-2", tabId: 1 } };
    }
    it("strictly bypasses Firefox's proxy for a Promote exclusion", async () => {
      const { manager, request } = routing();
      manager.globalProxy = { enabled: true, proxy: { type: "http", host: "127.0.0.1", port: 8080 } };
      manager.promotedProxyContainerIds = ["firefox-container-1"];
      expect(await manager.handleProxifiedRequest(request)).to.equal(null);
    });
    it("strictly bypasses Firefox's proxy for an explicit Disable Proxy container", async () => {
      const { context, manager, request } = routing();
      context.proxifiedContainers.hasAnyCached = () => true;
      context.proxifiedContainers.retrieve = async () => ({ proxy: { type: "direct" } });
      expect(await manager.handleProxifiedRequest(request)).to.equal(null);
    });
    it("keeps the extension's own control requests out of Firefox's proxy", async () => {
      const { manager, request } = routing();
      manager.globalProxy.enabled = true;
      request.originUrl = "moz-extension://phoenix/js/background/index.html";
      expect(await manager.handleProxifiedRequest(request)).to.equal(null);
    });
    it("preserves browser proxy settings when PhoenixBox routing is inactive", async () => {
      const { manager, request } = routing();
      expect(await manager.handleProxifiedRequest(request)).to.deep.equal({ type: "direct" });
    });
    it("retains container proxy precedence over the global proxy", async () => {
      const { context, manager, request } = routing();
      const proxy = { type: "http", host: "127.0.0.1", port: 9090 };
      context.proxifiedContainers.hasAnyCached = () => true;
      context.proxifiedContainers.retrieve = async () => ({ proxy });
      manager.globalProxy = { enabled: true, proxy: { type: "http", host: "127.0.0.1", port: 8080 } };
      expect(await manager.handleProxifiedRequest(request)).to.deep.equal(proxy);
    });
  });

  describe("listener-only Burp integration", () => {
    const token = "T".repeat(43);
    const pairing = { protocol: 2, host: "127.0.0.1", port: 8079, token };
    const current = { app: "phoenixbox-highlighter", protocol: 2, jar: "3.0.0" };
    const older = { ...current, protocol: 1, jar: "2.1.1" };
    const container = "firefox-container-2";
    const preset = { type: "http", host: "127.0.0.1", port: 8080 };

    function integration(replies) {
      const calls = [];
      const context = background({
        AbortSignal,
        fetch: async (url, options) => {
          calls.push({
            url, path: new URL(url).pathname, body: JSON.parse(options.body),
            headers: options.headers, redirect: options.redirect,
          });
          const reply = replies.shift();
          return { ok: true, status: 200, json: async () => reply };
        },
      });
      context.browser.runtime.getManifest = () => ({ version: "4.0.0" });
      const sync = load(context, "highlighterSync", "highlighterSync.init().catch((e) => LOG.error(\"highlighterSync: init failed\", e));");
      sync.enabled = true;
      sync.pairing = sync._readPairing(pairing);
      sync._clientId = async () => "C".repeat(32);
      return { sync, calls };
    }

    it("keeps discovery local for a LAN preset and preserves the LAN listener address", async () => {
      const assignments = { [container]: { status: "ok", address: "192.168.1.2:18080" } };
      const { sync, calls } = integration([current, current, { ...current, assignments }]);
      sync.burpPreset = { host: "192.168.1.2", port: 8079 };
      expect(await sync._discover()).to.deep.equal({ host: "127.0.0.1", port: 8079 });
      await sync._syncOnce();
      expect(calls.every((call) => new URL(call.url).hostname === "127.0.0.1")).to.equal(true);
      expect(calls[2].body.preset).to.deep.equal(sync.burpPreset);
      const route = await sync.route(container, { ...sync.burpPreset, type: "http" });
      expect(route[0]).to.include({ host: "192.168.1.2", port: 18080 });
    });

    it("rejects invalid saved and in-memory control targets before any fetch", async () => {
      const { sync, calls } = integration([]);
      for (const target of [{ ...pairing, host: "example.test" }, { ...pairing, host: "0.0.0.0" },
        { ...pairing, port: "8079" }, { ...pairing, port: 0 }]) {
        expect(sync._readPairing(target)).to.equal(null);
        sync.pairing = target;
        await sync._syncOnce();
        expect((await sync._requestPairing(target)).state).to.equal("error");
        await sync._closeListeners(target, () => true);
      }
      expect(calls).to.deep.equal([]);
      expect(sync._readPairing({ ...pairing, host: "LOCALHOST" })).to.deep.equal(pairing);
    });

    it("ignores old pairings and requires compatible discovery before sending credentials", async () => {
      const { sync, calls } = integration([older, older]);
      expect(sync._readPairing({ host: pairing.host, port: pairing.port, token })).to.equal(null);
      sync.addresses.set(container, { host: "127.0.0.1", port: 18080 });
      await sync._syncOnce();
      expect(await sync.route(container, preset)).to.equal(preset);
      expect(JSON.parse(sync._lastStatus).message).to.include("3.0.0");
      await sync._closeListeners(pairing, () => true);
      expect(calls.map((call) => call.path)).to.deep.equal(["/v1/hello", "/v1/hello"]);
      expect(calls[0].headers).to.not.have.property("Authorization");
    });

    it("sends the extension version and stops routing on an incompatible sync reply", async () => {
      const assignments = { [container]: { status: "ok", address: "127.0.0.1:18080" } };
      const { sync, calls } = integration([
        { ...current, status: "approved", token },
        current, { ...current, assignments },
        current, { ...older, assignments },
        current, { ...current, assignments: {} },
      ]);
      expect((await sync._requestPairing(pairing)).state).to.equal("approved");
      await sync._syncOnce();
      expect((await sync.route(container, preset))[0].port).to.equal(18080);
      await sync._syncOnce();
      expect(await sync.route(container, preset)).to.equal(preset);
      await sync._closeListeners(pairing, () => true);
      for (const call of calls) expect(call.redirect, call.path).to.equal("error");
      const writes = calls.filter((call) => call.path !== "/v1/hello");
      expect(writes.map((call) => call.path)).to.deep.equal(["/v1/pair", "/v1/sync", "/v1/sync", "/v1/sync"]);
      for (const call of writes) expect(call.body).to.include({ protocol: 2, firefox: "4.0.0" });
      expect(writes[3].body.release).to.equal(true);
    });
  });

  describe("worker request headers", () => {
    function headers() {
      const context = background();
      const handler = load(context, "requestHeaders", "requestHeaders.init().catch((e) => LOG.error(\"requestHeaders: init failed\", e));");
      handler.userAgentEnabled = true;
      handler.globalUserAgent = "Global-UA";
      handler.containerUserAgents = { "firefox-container-2": "Container-UA" };
      return { context, handler };
    }
    it("applies only the container user agent to a tabless worker", () => {
      const { handler } = headers();
      const result = handler._handleRequest({
        url: "https://app.example.test/api", tabId: -1, cookieStoreId: "firefox-container-2",
        proxyInfo: { type: "http" }, requestHeaders: [{ name: "User-Agent", value: "Firefox" }],
      });
      expect(result.requestHeaders).to.deep.equal([
        { name: "User-Agent", value: "Container-UA" },
      ]);
    });
    it("never registers a header rewrite listener for highlighting alone, including on unpair", async () => {
      const { context, handler } = headers();
      const browser = context.browser;
      const event = { addListener() {} };
      let onChange;
      browser.storage.local = storage({ highlighterEnabled: true, addContainerColorHeaderEnabled: true });
      browser.storage.onChanged = { addListener(listener) { onChange = listener; } };
      browser.tabs = { query: async () => [], onCreated: event, onRemoved: event };
      const listeners = new Set();
      browser.webRequest = { onBeforeSendHeaders: {
        addListener(listener) { listeners.add(listener); },
        removeListener(listener) { listeners.delete(listener); },
      } };
      await handler.init();
      expect(listeners.size).to.equal(0);
      onChange({ highlighterPairing: { newValue: { token: "paired" } } }, "local");
      onChange({ highlighterPairing: { newValue: null } }, "local");
      expect(listeners.size).to.equal(0);
      onChange({ containerUserAgents: { newValue: { "firefox-container-2": "Container-UA" } } }, "local");
      expect(listeners.size).to.equal(1);
      onChange({ containerUserAgents: { newValue: {} } }, "local");
      expect(listeners.size).to.equal(0);
    });
    it("leaves unrelated tabless background requests alone", () => {
      const { handler } = headers();
      expect(handler._handleRequest({ url: "https://example.test/", tabId: -1 })).to.deep.equal({});
      expect(handler._handleRequest({ url: "https://example.test/", tabId: -1, cookieStoreId: "firefox-default" })).to.deep.equal({});
    });
    it("still resolves normal tab requests when container metadata is missing", async () => {
      const { context, handler } = headers();
      context.browser.tabs = { get: async () => ({ cookieStoreId: "firefox-container-2" }) };
      const result = await handler._handleRequest({ url: "https://example.test/", tabId: 2, requestHeaders: [] });
      expect(result.requestHeaders).to.deep.equal([{ name: "User-Agent", value: "Container-UA" }]);
    });
  });

  describe("new container sync", () => {
    function syncing() {
      const context = background();
      const remote = {};
      context.browser.storage.sync = storage(remote);
      context.browser.contextualIdentities = {
        query: async () => [{ cookieStoreId: "firefox-container-9", name: "New persona", color: "red", icon: "circle" }],
      };
      context.backgroundLogic = { cookieStoreId: (id) => `firefox-container-${id}` };
      const identities = load(context, "identityState", "identityState.init();");
      const manager = load(context, "assignManager", "assignManager.init();");
      manager.storageArea.getSyncEnabled = async () => false;
      const synchronizer = load(context, "sync", "sync.init();");
      synchronizer.checkForListenersMaybeRemove = async () => {};
      synchronizer.checkForListenersMaybeAdd = async () => {};
      return { identities, manager, synchronizer, remote };
    }
    it("publishes a new identity from its creation backup without waiting for navigation", async () => {
      const { identities, synchronizer, remote } = syncing();
      await synchronizer.onIdentityChanged();
      const records = Object.entries(remote).filter(([key]) => key.startsWith("identity@@_"));
      expect(records).to.have.length(1);
      const uuid = records[0][1].macAddonUUID;
      expect(uuid).to.be.a("string").and.not.equal("");
      expect(await identities.lookupMACaddonUUID("firefox-container-9")).to.equal(uuid);
    });
    it("shares one UUID between an immediate assignment and concurrent backup", async () => {
      const { identities, manager, synchronizer, remote } = syncing();
      await Promise.all([
        manager.storageArea.set("https://example.test/", { userContextId: "9", neverAsk: false }),
        synchronizer.onIdentityChanged(),
      ]);
      const uuid = await identities.lookupMACaddonUUID("firefox-container-9");
      expect(uuid).to.be.a("string").and.not.equal("");
      expect((await manager.storageArea.get("https://example.test/")).identityMacAddonUUID).to.equal(uuid);
      expect(remote[`identity@@_${uuid}`].cookieStoreId).to.equal("firefox-container-9");
    });
  });
});
