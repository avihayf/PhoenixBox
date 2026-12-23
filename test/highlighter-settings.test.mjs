// Tests the popup's TypeScript directly: Node 22.18+ strips types natively, so
// pure modules under src/popup-ui/lib need no build step or extra test runner.
import chai from "chai";
import { createRequire } from "node:module";
import * as settings from "../src/popup-ui/lib/highlighterSettings.ts";

const { expect } = chai;
const require = createRequire(import.meta.url);
const background = require("../src/js/shared/highlighterSyncHelpers.js");

const TOKEN = "Z".repeat(43);

describe("highlighterSettings (popup)", () => {
  // The popup and the background page each carry these, because the UMD
  // helper cannot be imported into the Vite bundle. Pin them together.
  describe("parity with the background helpers", () => {
    for (const name of ["PROTOCOL", "CONTROL_PORT_FIRST", "CONTROL_PORT_LAST", "ENABLED_KEY", "PINS_KEY", "PAIRING_KEY", "STATUS_KEY", "CONNECT_REQUEST_KEY", "AUTO_PAIR_PAUSED_KEY"]) {
      it(`agrees on ${name}`, () => {
        expect(settings[name]).to.equal(background[name]);
      });
    }

    const pairingInputs = [
      `phx2:127.0.0.1:8079:${TOKEN}`,
      ` phx2:[::1]:8080:${TOKEN} `,
      `phx2:0.0.0.0:8081:${TOKEN}`,
      "phx2:127.0.0.1:8079:short",
      `phx1:127.0.0.1:8079:${TOKEN}`,
      "",
      null,
    ];
    it("agrees on what a pairing string means", () => {
      for (const input of pairingInputs) {
        expect(settings.parsePairingString(input), String(input))
          .to.deep.equal(background.parsePairingString(input));
      }
    });

    it("limits pasted and saved control addresses without restricting proxy addresses", () => {
      for (const host of ["127.0.0.2", "LOCALHOST", "::1", "0:0:0:0:0:0:0:1", "0000:0000:0000:0000:0000:0000:0000:0001"]) {
        const address = settings.formatAddress({ host, port: 8079 });
        const text = `phx2:${address}:${TOKEN}`;
        const parsed = settings.parsePairingString(text);
        expect(parsed, host).to.deep.equal(background.parsePairingString(text));
        expect(settings.isPaired(parsed), host).to.equal(true);
      }
      for (const host of ["0.0.0.0", "10.0.0.1", "localhost.example", "127.0.0.256", "127.0.0.1@example.test",
        "127.000.0.1", "127.1", "::", "::2", "::ffff:127.0.0.1", "example.test"]) {
        const address = settings.formatAddress({ host, port: 8079 });
        const text = `phx2:${address}:${TOKEN}`;
        expect(settings.parsePairingString(text), host).to.equal(null);
        expect(background.parsePairingString(text), host).to.equal(null);
        expect(settings.isPaired({ protocol: 2, host, port: 8079, token: TOKEN }), host).to.equal(false);
      }
      for (const port of ["8079", 8079.5, 8078, 8100, 0, 65536]) {
        expect(settings.isPaired({ protocol: 2, host: "::1", port, token: TOKEN }), String(port)).to.equal(false);
      }
      expect(settings.parsePairingString(`phx2:127.0.0.1:80800:${TOKEN}`)).to.equal(null);
      expect(settings.parseAddress("192.168.10.2:18080")).to.deep.equal({ host: "192.168.10.2", port: 18080 });
    });

    const addressInputs = ["127.0.0.1:18080", "[::1]:8080", "LOCALHOST:80", "host:0", "::1:80", "", undefined];
    it("agrees on what an address means", () => {
      for (const input of addressInputs) {
        expect(settings.parseAddress(input), String(input)).to.deep.equal(background.parseAddress(input));
      }
    });
  });

  describe("isPaired", () => {
    it("requires a protocol 2 pairing with host, integer port and token", () => {
      expect(settings.isPaired({ protocol: 2, host: "127.0.0.1", port: 8079, token: TOKEN })).to.equal(true);
      expect(settings.isPaired({ host: "127.0.0.1", port: 8079, token: TOKEN })).to.equal(false);
      expect(settings.isPaired({ protocol: 2, host: "127.0.0.1", port: "8079", token: TOKEN })).to.equal(false);
      expect(settings.isPaired(null)).to.equal(false);
    });
  });

  describe("describeStatus", () => {
    it("says what the user needs to know when paired", () => {
      expect(settings.describeStatus({ state: "error", message: "Can't reach it" }, true)).to.equal("Can't reach it");
      expect(settings.describeStatus({ state: "connected", jar: "3.0.0", addresses: { a: "127.0.0.1:18080" } }, true))
        .to.equal("Connected to Highlighter v3.0.0 · 1 listener");
      expect(settings.describeStatus({ state: "connected", addresses: {} }, true))
        .to.equal("Connected to Highlighter · 0 listeners");
    });

    it("says it is connecting, not unreachable, right after being switched on", () => {
      expect(settings.describeStatus({ state: "off" }, true, true)).to.match(/^Connecting/);
      expect(settings.describeStatus(null, true, true)).to.match(/^Connecting/);
    });

    it("says it is off, whatever the last status was", () => {
      const connected = { state: "connected", addresses: { a: "127.0.0.1:18080" } };
      expect(settings.describeStatus(connected, true, false)).to.match(/^Off\./);
      expect(settings.describeStatus(null, false, false)).to.match(/^Off\..*Connect/);
    });

    it("explains pairing failures and safely handles an old saved status", () => {
      expect(settings.describeStatus(null, false)).to.match(/Not paired/);
      expect(settings.describeStatus({ state: "searching" }, false)).to.match(/Looking for/);
      expect(settings.describeStatus({ state: "awaiting" }, false)).to.match(/Allow in Burp/);
      expect(settings.describeStatus({ state: "denied" }, false)).to.match(/denied/);
      expect(settings.describeStatus({ state: "error", message: "No answer in Burp." }, false)).to.equal("No answer in Burp.");
      expect(settings.describeStatus({ state: "legacy" }, false)).to.match(/Not paired/);
    });
  });

  describe("statusTone", () => {
    it("is nothing while off", () => {
      expect(settings.statusTone({ state: "connected" }, true, false)).to.equal(null);
    });
    it("is ok only when paired and connected", () => {
      expect(settings.statusTone({ state: "connected" }, true, true)).to.equal("ok");
      expect(settings.statusTone({ state: "connected" }, false, true)).to.equal("pending");
    });
    it("is bad for errors and a denial", () => {
      expect(settings.statusTone({ state: "error" }, true, true)).to.equal("bad");
      expect(settings.statusTone({ state: "denied" }, false, true)).to.equal("bad");
    });
    it("is pending while connecting or waiting for pairing", () => {
      for (const state of ["off", "searching", "awaiting", "unpaired"]) {
        expect(settings.statusTone({ state }, state === "off", true), state).to.equal("pending");
      }
      expect(settings.statusTone(null, true, true)).to.equal("pending");
    });
  });
});
