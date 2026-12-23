# PhoenixBox 4.0.0 — AMO source build

This archive contains the current source files that produced the submitted extension, including
the unminified React/TypeScript popup, background scripts, tests, and dependency lockfile.

Build environment used: macOS ARM64, Node.js **24.19.0**, npm **12.0.2**. The build also supports
Linux. Node.js must satisfy `>=22.18 <25`; `.nvmrc` selects the tested Node version.
Install Node.js from https://nodejs.org and npm 12.0.2 from the official npm registry if needed.

From the extracted archive's root:

```sh
npm ci
npm run build
```

The extension files are generated in `dist/`, and the unsigned AMO upload is
`web-ext-artifacts/phoenixbox-4.0.0.zip`. Compare the unpacked upload with `dist/`;
ZIP timestamps are not part of the extension's contents. No private services, environment
variables, signing credentials, or companion JAR are needed to reproduce the Firefox build.

For verification, run `npm test`. Source-package tests additionally use Python 3.9+:
`python3 -m unittest discover -s test -p source_package_test.py`.
Python is needed only by the maintainer's `npm run package:source` command and its tests,
not by the extension build or runtime.

See [the reviewer notes](docs/AMO_REVIEWER_NOTES.md) for permission justifications, data flows,
the optional Burp companion, build details, and the two React DOM linter warnings.
