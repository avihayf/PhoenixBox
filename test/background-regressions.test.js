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

  describe("worker request headers", () => {
    function headers() {
      const context = background();
      const handler = load(context, "requestHeaders", "requestHeaders.init().catch((e) => LOG.error(\"requestHeaders: init failed\", e));");
      handler.userAgentEnabled = true;
      handler.globalUserAgent = "Global-UA";
      handler.containerUserAgents = { "firefox-container-2": "Container-UA" };
      handler._enabled = true;
      handler._containerColors.set("firefox-container-2", "red");
      return { context, handler };
    }
    it("uses a tabless worker's container for UA and legacy colour headers", () => {
      const { handler } = headers();
      const result = handler._handleRequest({
        url: "https://app.example.test/api", tabId: -1, cookieStoreId: "firefox-container-2",
        proxyInfo: { type: "http" }, requestHeaders: [{ name: "User-Agent", value: "Firefox" }],
      });
      expect(result.requestHeaders).to.deep.equal([
        { name: "User-Agent", value: "Container-UA" },
        { name: "X-MAC-Container-Color", value: "red" },
      ]);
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
