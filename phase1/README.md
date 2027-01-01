# ARCHON browser lab · Phase 1

An isolated feasibility prototype. The existing React workspace and backend are unchanged. No credentials or external runtime services are needed to inspect a ZIP. GitHub URL mode contacts GitHub directly.

## Try it

From PowerShell in the repository root, with the installed dependencies and output in this workspace:

```powershell
Set-Location phase1
npm start
```

Open [the local static preview](http://127.0.0.1:4178/). Choose **Open local ZIP** and select [example.zip](example.zip). Select **ui/App.tsx** to follow three imports. Select **api/main.py** to follow the Python link. Click a filename in the inspector to move to its neighbor. **Clear results** removes the active display. Reopen a ZIP after refreshing.

[Example screenshot](preview.png) · [Phase 1 report](../docs/PHASE1_BROWSER_REPORT.md)

On a clean checkout use Node 20.20.2 or compatible, run `npm ci --ignore-scripts` and `npm run build` inside this directory first. Build from the repository because the prototype imports the original layout helper. Only `phase1/dist/` is needed for serving. Never serve the checkout root. Use HTTP with JavaScript and WASM MIME types, not file URLs. `serve.mjs` is a loopback static preview with a restrictive content security policy, no-store headers and no POST handler. Ctrl+C stops a foreground preview.

## Repeat checks

```powershell
npm test
$env:BROWSER_CHANNEL = 'msedge'
node test.mjs
Remove-Item Env:BROWSER_CHANNEL
node test.mjs --live
```

The local suite uses an installed Chrome or Edge and a disposable profile. It reads [inert test inputs](../tests/phase0/cases.json), generates synthetic ZIPs and intercepts GitHub error scenarios in the **test harness only**. No public repository is needed for that suite. The live test requests two actual GitHub projects and independently downloads the pinned archives for comparison. It can fail with network or rate limits. No analyzed project code is run. Add `--record` to a node test invocation only to replace its corresponding measurement JSON.

## Interpretation

This graph is a file-level import neighborhood, not a runtime trace or the full System Universe. Arrows point to candidate internal import targets. Up to eight neighbors, 30 adjacent edges and 100 inspector entries per category are displayed. The selector pages through all parsed files. Missing links can reflect unsupported language features, name resolution, unavailable files or parse errors. A successful parse does not imply complete repository understanding.

- Supported source extensions are py, ts, tsx, js and jsx. Supported ZIPs use standard UTF-8 paths, a single disk, ZIP32, stored or deflate compression and no encryption. Symlinks are skipped.
- The 24 MiB input, 64 MiB expanded, 10,000 ZIP entry, 5,000 eligible source and 256 KiB per-source limits are prototype safeguards. Use a smaller selected project for large inputs. No raw source upload, browser database, localStorage, external AI, account, or backend API.
- URL mode accepts canonical public HTTPS github.com owner/repository links. The application attempts a commit-pinned ZIP. If blocked it can read up to 20 eligible blobs from a tree. Use a local ZIP for broader coverage. Metadata and tree limits can still reject a URL.
- Do not rely on filename filtering as comprehensive secret detection. Only use files you are authorized to inspect. Treat the prototype as local development software.

