# Owned original reference tests

These9 original test files belong to spreadsheet because their imported source modules match this repository’s exact captured blobs. Current implementation files and assertions are unchanged. Import and proven fixture/resource URL locators are ported to this repository; no cross-repository private source imports or compatibility path shims are added.

Mechanical source-test baseline `a412224b5903fd4626c9134ed5a72e9e59eec145`; merge `7add90346a560c48b93efc3839264ccd6a2f570c`. Private phase44 preserves earlier paths, explicit copy boundaries and source-to-result commit/ref maps. The locator-normalized complete AST is unchanged, not just selected assertions.

Run `npm run test:reference`. This is Node unit/reference qualification of the retained domain modules, not browser/worker/kernel/renderer/storage/authentication/human-agent acceptance. Current app hosting/build and shared-operation integration gates remain separately open.

Captured baseline and current port: 13 pass, 0 fail, 0 cancelled, 0 skipped across 13 reported Node subtests. Top-level assertion-only files count as one reported Node subtest, not individual assertions.

## Imported workbook regressions

Use Node 22, a WebOS Runtime checkout with its builder dependencies installed,
and Python with Playwright Chromium. Run in this app directory in Bash.
Set `RUNTIME` to the Runtime repository root.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run test:reference
node "$RUNTIME/active-system/tools/app-builder/build.mjs" \
  <(printf '{"source":"%s/..","output":"%s/node_modules/.qa","apps":["spreadsheet"]}' "$PWD" "$PWD")
python -B tests/import_browser.py node_modules/.qa
```

The browser fixture routes every request to local bundle files or an in-memory
page. It exercises the real converter worker and editor with touch input at
390px and 1280px. The synthetic host checks the editor, revision handling,
formula display, CSV roundtrip, filename collisions and replacement races.
Use the separate `tests/workbook_browser.py` harness for a disposable Desktop
with real command registration and storage.

Run the temporary-storage regression with the same bundle and the Storage checkout.

```sh
python -B tests/revision_browser.py node_modules/.qa "$STORAGE/active-system/storage/browser"
```

At desktop and phone widths this opens a real in-memory workspace and exercises
the Save shortcut, cancelled replacement, stale launch, retry, name reuse, move
back, conflicting write, remount and recovery under a different name. A shortcut
that downloads data fails the test. The signed-in mirror has its own sync tests.
