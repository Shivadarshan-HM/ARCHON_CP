# ARCHON Phase 35 verification

## Scope

The product still runs in the browser. The test harness and static preview use local developer tools. No account, database, API key, service, added package or deployment is required. The pre-change backup at backups/phase35-before.zip contains 139 source, configuration, style and test files. Its ZIP integrity check passed. It is a scoped backup, not a copy of the entire checkout.

## Real-source checks

Run `node phase35.live.mjs` from frontend/browser with Chrome installed. This opt-in test fetches public source files using the test runner, forms in-memory ZIPs and submits them to the production browser worker. It checks the expected declaration at the expected path and rejects off-origin browser requests. Repository code is treated as data. Branch heads can change. See the test file for exact file pairs and branches.

| Project | Expected declaration | Source bytes | Files read | Text scans | Worker ms |
| --- | --- | ---: | ---: | ---: | ---: |
| React | useState | 8770 | 2 | 2 | 336 |
| Next.js | Server | 198799 | 2 | 1 | 743 |
| FastAPI | FastAPI | 490899 | 2 | 0 | 853 |
| Django | HttpRequest | 57922 | 2 | 0 | 345 |
| Spring Boot | SpringApplication | 71206 | 2 | 0 | 318 |
| Flutter | Widget | 329130 | 2 | 2 | 593 |
| Express | createApplication | 16012 | 2 | 0 | 374 |
| Laravel framework | Router | 75357 | 2 | 0 | 458 |
| Gin | Engine | 40650 | 2 | 0 | 297 |
| Actix Web | App | 83226 | 2 | 0 | 391 |

All ten checks passed. The first run skipped both React files and one Next.js file. Exported header recovery retains those files with partial coverage. The original benchmark incorrectly expected BaseServer in Next.js. Inspection showed the declaration was Server. Dart recovery also picked up the previously missed abstract Widget class. The elapsed times include cold worker startup and ZIP processing, exclude remote download, and describe one run on this machine. The test does not establish general precision, recall, whole-project performance or completeness of workflow links.

Run `node phase35.check.mjs --live` to test direct browser retrieval separately. The full public repository sindresorhus/is-plain-obj at 666df7c10035f7e26f27ec214fe5ae3173435f34 yielded six of six eligible files. Chrome could not read the ZIP. Commit-pinned raw retrieval succeeded for all six files with no REST blob reads. One file used a text scan. Branch, tag, nested path, rate limit and commit URL behavior also have deterministic tests in loaders.check.mjs.

## Regression and privacy

The strict TypeScript browser build passed. 120 unit, session, export and loader checks passed, plus 3 additional checks in phase35.unit.mjs. Run `node phase35.check.mjs` for offline UTF-16 endianness, source excerpts, continuous reading, search and network isolation. Run `node privacy.check.mjs` to inspect bundled scripts and observe browser communication, storage, clipboard, tab, session and reload behavior. Its static scanner excludes the exact WebSocket detection regex and UI label in signals.ts because they are data. Socket API references and runtime connection events are still checked.

## Changes and limits

- phase1/input.ts, RepositoryForm.tsx, engine/loadRepository.ts and engine/githubSources.ts add public revision and tree links, longer safe paths and isolated downloads for large files. Ref resolution tries the longest candidate first on 404 or 422. GitHub may still restrict anonymous traffic. A subtree can require the whole archive, and references outside the selected directory cannot resolve.
- phase1/analysis.ts, engine/excerpt.ts and engine/manifests.ts share strict decoding for UTF-8 and BOM-marked UTF-16. The parser reuses the eligible path set on complete scans. Syntax recovery is limited to declarations and is reported as a text scan.
- engine/languageImports.ts builds a basename index and splits ambiguous groups as needed. engine/polyglot.ts recognizes Dart class modifiers. exports/portable.ts decodes large imports incrementally. JSON parsing, syntax trees, source text and accumulated evidence still require sufficient memory.
- Local ZIP paths remain UTF-8. ZIP encryption and multi-volume archives are unsupported. Paths are bounded at 4096 UTF-16 code units and portable file indexes retain a 64-component depth check. Public URL analysis contacts GitHub. Open private repositories locally. Browser memory, manually downloaded files and browser or operating system behavior are outside an application-level no-persistence guarantee.

## Browser stress tests

- memory.check.mjs opened 2,001 TypeScript files including a million-line fixture in 15.58 seconds to first preview. The measured page JS heap was 2,483,540 bytes before, 6,276,180 after opening and 4,803,796 after clearing. The post-clear heap remained above baseline. This measurement excludes peak worker and native memory. There were 45 progress events, zero active workers after the first preview, and a 40,020-byte ZIP offset table. Paging and session clearing passed.
- polyglot.check.mjs passed JavaScript and Go syntax checks above 3 MiB, 40,005 linked calls, 10,003 OpenAPI findings and a portable round trip. It also passed mixed-language workflow, reverse impact, aliases, package, route mount, protocol, ORM, SQL and example-key privacy checks.
- privacy.check.mjs passed on the final Chrome build. No prohibited network or persistent storage activity was observed in the exercised local workflows. GitHub opt-in was checked separately with intercepted requests.
