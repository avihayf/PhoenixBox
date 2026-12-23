# Installation Guide

Complete installation instructions for PhoenixBox.

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [For End Users](#for-end-users)
- [For Developers](#for-developers)
- [Building from Source](#building-from-source)
- [Burp Suite Extension](#burp-suite-extension)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

### Required

- **Firefox 142.0 or later** — any edition at 142 or later works (standard release, Developer Edition, Nightly, or an ESR once it reaches 142). Developer Edition is **not** required.
  - Download: [Firefox](https://www.mozilla.org/firefox/)

### For building from source (developers only)

- **Node.js 22+**
  - Download: [Node.js](https://nodejs.org/)

### Optional

- **Burp Suite** (Community or Professional) - For request highlighting
  - Download: [Burp Suite](https://portswigger.net/burp/communitydownload)
- **Java 17 or higher** - For Burp extension
  - Usually included with Burp Suite

---

## For End Users

Install the signed build from **Firefox Add-ons (AMO)**, where Mozilla signs the extension. That signed version installs on **any** Firefox 142.0 or later — standard release, ESR, Developer Edition, or Nightly — with no `about:config` changes.

### Firefox Add-ons (recommended)

1. **Open the listing**
   - Go to [PhoenixBox on addons.mozilla.org](https://addons.mozilla.org/firefox/addon/phoenixbox/), or search "PhoenixBox" on [addons.mozilla.org](https://addons.mozilla.org).
2. **Install**
   - Click **Add to Firefox**, then **Add** when prompted.
3. **Verify**
   - Look for the PhoenixBox icon in the toolbar (pin it if needed) and click it — you'll see the pre-configured Attacker, Victim, Admin, and Member containers.

Firefox keeps the extension updated automatically as new versions are published.

> **Note:** The `.xpi` attached to [GitHub Releases](https://github.com/avihayf/PhoenixBox/releases) is an **unsigned** developer build. Standard Firefox won't install it permanently — use it with Firefox Developer Edition or Nightly (see [For Developers](#for-developers)).

---

## For Developers

### Development Setup

1. **Clone the Repository**
   ```bash
   git clone https://github.com/avihayf/PhoenixBox.git
   cd PhoenixBox
   ```

2. **Install Dependencies**
   ```bash
   npm install
   ```

3. **Build the Extension**
   ```bash
   npm run build
   ```
   
   This creates a `dist/` directory with the built extension.

4. **Load in Firefox**
   - Open Firefox Developer Edition
   - Go to `about:debugging#/runtime/this-firefox`
   - Click "Load Temporary Add-on..."
   - Select `dist/manifest.json`

### Installing the release .xpi (unsigned)

The `.xpi` attached to GitHub Releases is unsigned, so it only installs permanently on Firefox Developer Edition or Nightly:

1. Open Firefox Developer Edition (or Nightly).
2. Go to `about:config` and set `xpinstall.signatures.required` to `false`.
3. Download the `.xpi` from the [Releases page](https://github.com/avihayf/PhoenixBox/releases).
4. Drag the `.xpi` into the browser (or **File → Open File**), then click **Add**.

On standard Firefox, use the signed [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/phoenixbox/) build instead.

### Development Mode with Auto-reload

```bash
npm run dev
```

This will:
- Build the extension into `dist/`
- Launch Firefox (your default install; set `FIREFOX_BIN` to use another, e.g. Developer Edition)
- Load `dist/` as a temporary add-on and reload it when `dist/` changes

It does **not** rebuild on source changes — re-run `node scripts/build-extension.mjs` after editing `src/`.

### Linting

```bash
npm run lint        # Run all linters
npm run lint:js     # ESLint over JavaScript and the TypeScript popup
npm run lint:css    # CSS only
npm run lint:html   # HTML only
```

### Testing

Tests use Mocha and Chai:

```bash
npm test            # Type-check, all linters, then unit tests
npm run test:unit   # Unit tests only
npm run typecheck   # TypeScript only
```

Tests live in `test/`. Background logic is covered through the pure helpers in `src/js/shared/`, and popup logic by importing `src/popup-ui/lib/*.ts` directly — Node 22.18+ strips TypeScript types natively, so `.test.mjs` files need no build step.

---

## Building from Source

### Build Commands

```bash
# Build extension
npm run build

# Create XPI package
npm run package

# Development mode
npm run dev

# Run tests
npm run test
```

### Build Output

```
dist/
├── manifest.json
├── popup/              # React popup built by Vite
├── js/                 # background page, content script, shared helpers
├── css/
├── img/
├── fonts/
├── _locales/
└── *.html              # options, page-action, confirm and endpoint-results pages
```

### Creating Release Package

```bash
# Test, build and package
npm run package

# Output: phoenixbox-<version>.xpi in the repo root (unsigned; AMO signs it)
```

---

## Burp Suite Extension

### Installation

1. **Download** `PhoenixBoxHighlighter-3.0.0.jar` from the [3.0.0 release](https://github.com/avihayf/PhoenixBox-Highlighter/releases/tag/v3.0.0).

2. **Install in Burp Suite**
   - Open Burp Suite
   - Go to **Extensions** → **Installed** → **Add**
   - Extension type: **Java**
   - Click "Select file..."
   - Choose `PhoenixBoxHighlighter-3.0.0.jar`
   - Click **"Next"**

3. **Verify Installation**
   - Check Extensions list
   - Confirm that **PhoenixBox – Firefox Container Proxy Integration v3.0.0** is enabled
   - Burp has a new **PhoenixBox** tab

4. **Turn on the Highlighter and pair in Firefox**
   - After upgrading from earlier major versions, pair again. Protocol 2 requires a new pairing.
   - Select the **Burp Suite** proxy preset in PhoenixBox, then turn on the **Highlighter** tile
   - Click **Allow** in Burp’s **PhoenixBox** tab. Run Firefox and Burp on the same machine. For a LAN proxy preset, paste a fresh pairing string beginning with `phx2:` from that tab into **Highlighter → Pair manually** in Firefox.
   - Pairing enables listener-based highlighting. Without pairing, existing proxy rules still work and PhoenixBox sends no container headers.

### Requirements

- Burp Suite Community or Professional
- Java 17 or higher
- PhoenixBox 4.0.0 or later in Firefox
- PhoenixBox – Firefox Container Proxy Integration 3.0.0 or later in Burp

See [BURP_SUITE_SETUP.md](BURP_SUITE_SETUP.md) for detailed setup.

---

## Troubleshooting

### Extension Won't Install

**Problem**: "This add-on could not be installed because it appears to be corrupt"

**Solutions**:
1. Make sure you're on Firefox 142.0 or later (`about:support` shows your version)
2. Install from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/phoenixbox/) or use the signed `PhoenixBox.xpi` from [Releases](https://github.com/avihayf/PhoenixBox/releases) — don't sideload an unsigned `dist/` build
3. Download the file again (it may have been corrupted during download)

---

### Extension Disappears After Firefox Restart

**Problem**: Extension loaded as temporary add-on

**Solution**:
- Temporary add-ons unload when Firefox closes
- Use permanent installation method (Option 1 above)
- OR: Reload temporary add-on each time

---

### Build Fails

**Problem**: `npm run build` fails with errors

**Solutions**:
1. Ensure Node.js 22.18 or later (below 25) is installed: `node --version`
2. Delete `node_modules` and run `npm ci` — keep `package-lock.json`, it pins the tested dependency versions
3. Check for errors in console output

---

### Burp Extension Won't Load

**Problem**: Burp reports errors loading extension

**Solutions**:
1. Check that Burp is running on Java 17 or later
2. Check Burp Output tab for error messages
3. Verify that the downloaded file is the companion JAR
4. Try re-downloading the JAR file

---

### Proxy Not Working

**Problem**: Proxy enabled but traffic doesn't go through Burp

**Solutions**:
1. Verify Burp is listening on configured port (usually 8080)
2. Check Firefox proxy settings (should be configured by extension)
3. Ensure "Intercept" is off in Burp Proxy tab
4. Try toggling proxy off and on in PhoenixBox
5. Check for conflicting proxy extensions

---

### Requests Not Highlighted in Burp

**Problem**: A container's requests aren't coloured in Burp

**Solutions**:
1. The **Highlighter** tile must be on; its gear should say *Connected*. If not, pair again.
2. Check that **PhoenixBox – Firefox Container Proxy Integration** is enabled in Burp and that its **PhoenixBox** tab lists the container
3. Make sure the container's traffic goes through the Burp preset (and is promoted, if you promote containers)
4. Open the container: **Burp Listener** shows any error, e.g. a pinned address in use

---

### Container Colors Not Syncing

**Problem**: Colors in Firefox don't match Burp highlights

**Solutions**:
1. Reload Burp extension
2. Restart Burp Suite
3. Clear browser cache
4. Verify extension versions match

---

## Platform-Specific Notes

### macOS

- Firefox Developer Edition installs to `/Applications/Firefox Developer Edition.app`
- Java typically at `/usr/libexec/java_home -v 11`
- May need to allow unsigned extensions in Security preferences

### Linux

- Install Firefox Developer Edition via package manager or tarball
- Java via apt/yum: `sudo apt install openjdk-11-jdk`
- Check SELinux if extension loading fails

### Windows

- Download Firefox Developer Edition installer
- Java from Oracle or OpenJDK
- May need to run Firefox as administrator for extension installation

---

## Next Steps

After installation:

1. **Configure Proxy** - Set up Burp Suite connection
2. **Create Containers** - Customize containers for your workflow
3. **Assign Sites** - Configure automatic site assignments
4. **Choose Theme** - Select your preferred UI theme

See [FEATURES.md](FEATURES.md) for complete feature documentation.

---

## Support

- 🐛 [Report Issues](https://github.com/avihayf/PhoenixBox/issues)
- 💬 [Discussions](https://github.com/avihayf/PhoenixBox/discussions)
- 📖 [Documentation](../README.md)
