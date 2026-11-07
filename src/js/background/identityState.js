/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

window.identityState = {
  keyboardShortcut: {},
  storageArea: {
    area: browser.storage.local,

    getContainerStoreKey(cookieStoreId) {
      const storagePrefix = "identitiesState@@_";
      return `${storagePrefix}${cookieStoreId}`;
    },

    async get(cookieStoreId) {
      const storeKey = this.getContainerStoreKey(cookieStoreId);
      const storageResponse = await this.area.get([storeKey]);
      if (storageResponse && storeKey in storageResponse) {
        if (!storageResponse[storeKey].macAddonUUID){
          storageResponse[storeKey].macAddonUUID = uuidv4();
          await this.set(cookieStoreId, storageResponse[storeKey]);
        }
        return storageResponse[storeKey];
      }
      // If local storage doesn't have an entry, look it up to make sure it's
      // an in-use identity.
      const identities = await browser.contextualIdentities.query({});
      const match = identities.find(
        (identity) => identity.cookieStoreId === cookieStoreId);
      if (match) {
        const defaultContainerState = identityState._createIdentityState();
        await this.set(cookieStoreId, defaultContainerState);
        return defaultContainerState;
      }
      return false;
    },

    set(cookieStoreId, data) {
      const storeKey = this.getContainerStoreKey(cookieStoreId);
      return this.area.set({
        [storeKey]: data
      });
    },

    async remove(cookieStoreId) {
      const storeKey = this.getContainerStoreKey(cookieStoreId);
      return this.area.remove([storeKey]);
    },

    async setKeyboardShortcut(shortcutId, cookieStoreId) {
      identityState.keyboardShortcut[shortcutId] = cookieStoreId;
      return this.area.set({[shortcutId]: cookieStoreId});
    },

    async loadKeyboardShortcuts () {
      const identities = await browser.contextualIdentities.query({});
      for (let i=0; i < backgroundLogic.NUMBER_OF_KEYBOARD_SHORTCUTS; i++) {
        const key = "open_container_" + i;
        const storageObject = await this.area.get(key);
        if (storageObject[key]){
          identityState.keyboardShortcut[key] = storageObject[key];
          continue;
        }
        if (identities[i]) {
          identityState.keyboardShortcut[key] = identities[i].cookieStoreId;
          continue;
        }
        identityState.keyboardShortcut[key] = "none";
      }
      return identityState.keyboardShortcut;
    },

    /*
     * Looks for abandoned identity keys in local storage, and makes sure all
     * identities registered in the browser are also in local storage. (this
     * appears to not always be the case based on how this.get() is written)
     */
    async upgradeData() {
      const identitiesList = await browser.contextualIdentities.query({});

      for (const identity of identitiesList) {
        // ensure all identities have an entry in local storage
        await identityState.addUUID(identity.cookieStoreId);
      }
      
      const macConfigs = await this.area.get();
      for(const configKey of Object.keys(macConfigs)) {
        if (configKey.includes("identitiesState@@_")) {
          const cookieStoreId = String(configKey).replace(/^identitiesState@@_/, "");
          const match = identitiesList.find(
            localIdentity => localIdentity.cookieStoreId === cookieStoreId
          );
          if (cookieStoreId === "firefox-default") continue;
          if (!match) {
            await this.remove(cookieStoreId);
            continue;
          }
          if (!macConfigs[configKey].macAddonUUID) {
            await identityState.storageArea.get(cookieStoreId);
          }
        }
      }
    },

  },

  /** @type {Map<string, Promise>} cookieStoreId -> tail of that container's write queue */
  _stateLocks: new Map(),

  /**
   * Read-modify-write one container's state with no other writer in between.
   *
   * Hide, un-hide, move-to-window and the isolation toggle all read the state,
   * await other work, then write it back. Two of them overlapping meant the
   * later write carried a stale copy — an un-hide finishing after a hide
   * wrote `hiddenTabs: []` over the tabs the hide had just recorded, and
   * those tabs were gone for good. Calls for the same container now queue.
   *
   * `mutate` receives the state (or null if the container no longer exists,
   * in which case nothing is written) and may change it in place; its return
   * value is passed through.
   */
  withContainerState(cookieStoreId, mutate) {
    const previous = this._stateLocks.get(cookieStoreId) || Promise.resolve();
    const current = previous.catch(() => {}).then(async () => {
      const state = await this.storageArea.get(cookieStoreId);
      if (!state) return mutate(null);
      if (!Array.isArray(state.hiddenTabs)) state.hiddenTabs = [];
      const result = await mutate(state);
      await this.storageArea.set(cookieStoreId, state);
      return result;
    });
    this._stateLocks.set(cookieStoreId, current);
    const release = () => {
      if (this._stateLocks.get(cookieStoreId) === current) this._stateLocks.delete(cookieStoreId);
    };
    current.then(release, release).catch(() => {});
    return current;
  },

  /**
   * Take a container's hidden-tab list and empty it, in one locked step.
   *
   * Whoever claims the list owns reopening those tabs, so two un-hides (or an
   * un-hide and a move-to-window) can no longer both reopen them.
   */
  claimHiddenTabs(cookieStoreId) {
    return this.withContainerState(cookieStoreId, (state) => {
      if (!state) return [];
      const claimed = state.hiddenTabs;
      state.hiddenTabs = [];
      return claimed;
    });
  },

  /** Put back hidden tabs that could not be reopened, so they are not lost. */
  returnHiddenTabs(cookieStoreId, tabs) {
    if (!tabs || !tabs.length) return Promise.resolve();
    return this.withContainerState(cookieStoreId, (state) => {
      if (state) state.hiddenTabs.push(...tabs);
    });
  },

  /**
   * Record tabs so un-hide can bring them back.
   *
   * Takes the tabs explicitly rather than querying for them: the caller has
   * already decided which ones it is going to close, and a second query here
   * could see a different set, closing a tab that was never recorded.
   *
   * @param {string} cookieStoreId
   * @param {object[]} tabs tabs the caller is about to close.
   */
  storeHidden(cookieStoreId, tabs) {
    return this.withContainerState(cookieStoreId, (state) => {
      if (!state) return false;
      for (const tab of (tabs || [])) {
        state.hiddenTabs.push(PhoenixBoxReviewHelpers.sanitizeHiddenTab(tab));
      }
      return state;
    });
  },

  async updateUUID(cookieStoreId, uuid) {
    if (!cookieStoreId || !uuid) {
      throw new Error ("cookieStoreId or uuid missing");
    }
    const containerState = await this.storageArea.get(cookieStoreId);
    containerState.macAddonUUID = uuid;
    await this.storageArea.set(cookieStoreId, containerState);
    return uuid;
  },

  async addUUID(cookieStoreId) {
    const existing = await this.lookupMACaddonUUID(cookieStoreId);
    if (existing) return existing;
    // Creation backup and an immediate site assignment may race. Initialize
    // through the existing per-container queue so both publish the same UUID.
    return this.withContainerState(cookieStoreId, (state) => state ? state.macAddonUUID : false);
  },

  // Both lookups used to read the whole of storage.local — every container's
  // hidden-tab list and every site assignment — to find one entry, and sync
  // calls them once per container and per site on every run.

  async lookupMACaddonUUID(cookieStoreId) {
    // This stays a lookup, because if the cookieStoreId doesn't
    // exist, this.get() will create it, which is not what we want.
    const cookieStoreIdKey = cookieStoreId.includes("firefox-container-") ?
      cookieStoreId : "firefox-container-" + cookieStoreId;
    const key = this.storageArea.getContainerStoreKey(cookieStoreIdKey);
    const stored = await this.storageArea.area.get(key);
    return stored[key] ? stored[key].macAddonUUID : false;
  },

  // Only live containers are candidates: every caller acts on the result as
  // a container that exists (removing it, or reassigning a site to it).
  async lookupCookieStoreId(macAddonUUID) {
    const identities = await browser.contextualIdentities.query({});
    const keys = identities.map((identity) =>
      this.storageArea.getContainerStoreKey(identity.cookieStoreId));
    if (!keys.length) return false;
    const stored = await this.storageArea.area.get(keys);
    for (const identity of identities) {
      const state = stored[this.storageArea.getContainerStoreKey(identity.cookieStoreId)];
      if (state && state.macAddonUUID === macAddonUUID) {
        return identity.cookieStoreId;
      }
    }
    return false;
  },

  _createIdentityState() {
    return {
      hiddenTabs: [],
      macAddonUUID: uuidv4()
    };
  },

  init() {
    this.storageArea.loadKeyboardShortcuts();
  }
};

identityState.init();

function uuidv4() {
  // https://stackoverflow.com/questions/105034/create-guid-uuid-in-javascript
  return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c =>
    (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
  );
}
