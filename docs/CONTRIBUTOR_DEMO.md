# Find the code behind a delivery estimate

A contributor wants to change the estimate for local deliveries. Before editing, find the public endpoint, the implementation that returns the number of days and the test that needs review.

Use [parcel-demo.zip](parcel-demo.zip), a seven-file reading exercise included with ARCHON. You do not need GitHub access, a key or a running sample service. ARCHON reads the source without installing its dependencies or executing the project.

## Open the map

Start ARCHON using the [browser quickstart](../README.md#browser-quickstart). Select **Choose ZIP** and open the archive. Four JavaScript files are eligible. The map shows four folders and two resolved internal imports. Select **api**, then **routes.js**. Switch between **Structure** and **Imports** to distinguish containment from dependencies.

![Parcel project with four folders in the 3D architecture view](phase22-map.png)

## Follow the change

1. Select **Contributor guide**, search for `/delivery` and choose **api/routes.js**. Locate **CONTRIBUTING.md** and return to the guide. This action locates the file in the index. Open the original file to read the instructions.
2. Choose **Inspect api/routes.js**. Line 4 connects `GET /delivery` to `estimate`. The preview protects source containing environment reads. For this included sample, choose **Show original source**, verify the line and hide it again. On your own projects, review the content before sharing your screen.
3. Return to the guide and choose **Trace estimate**. Check the import at `api/routes.js:2` and the implementation in `lib/delivery.js`. The local branch returns two days. The other branch returns five. The route reads `DEFAULT_REGION` when the query does not provide a region.
4. Use **Jump to** and **Go** to return to **Contributor guide**. Choose **Inspect file impact** and find `tests/routes.test.js`. Inspect its import on line 1, then review the assertion for local delivery. A static import identifies a test candidate. It cannot prove that the test passes.
5. Mark the four guide reminders as you review them. They stay checked when jumping between sections for the same target. Changing target or reopening a saved analysis starts fresh.

![Contributor guide with the four review steps marked](phase22-guide.png)

## Share the findings

Use **Back to top** and **Export analysis**. Download the documentation ZIP and confirm that API_DOCUMENTATION.md includes `GET /delivery`. Review the files before sharing. Paths and environment variable names can identify a project.

Save a portable session, clear the workspace and reopen the .archon.json file. Confirm that the map is available without source text. Reopen the original ZIP for local excerpts.

## Facilitator checklist

For a usability session, give the contributor only the opening task and the ZIP first. Record which of the following tasks they complete unassisted, where they hesitate, elapsed time and any keyboard or screen reader barriers. Offer the walkthrough only after observing their first attempt.

| Task | Evidence to look for |
| --- | --- |
| Explain where the request starts | Identifies the route, method and handler |
| Locate the business rule | Finds the helper and explains the two return values |
| Check change impact | Identifies the test candidate and distinguishes evidence from execution |
| Produce a handoff | Finds the route in exported Markdown and explains the saved session's limits |

The automated walkthrough runs with `npm --prefix frontend run test:contributor` from the root after a browser build. It checks navigation and output. Only a human session can establish how easily a first-time contributor completes the task.
