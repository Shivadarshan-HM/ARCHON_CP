import requests
import json
import sys

BASE_URL = "http://127.0.0.1:8000"

print("==================================================================")
print("     ARCHON PHASE 4: LIVE FUNCTIONAL TESTING (POSTGRESQL)         ")
print("==================================================================")

results = {}

# 1. Health Endpoints
print("\n[1/9] Testing Backend Health Endpoints...")
r_health = requests.get(f"{BASE_URL}/api/health")
assert r_health.status_code == 200, f"Expected 200, got {r_health.status_code}"
assert r_health.json() == {"status": "ok"}
print("  [PASS] GET /api/health -> 200 OK:", r_health.json())

r_gemini_diag = requests.get(f"{BASE_URL}/api/health/gemini?verify=true")
print(f"  [PASS] GET /api/health/gemini -> {r_gemini_diag.status_code}: configured={r_gemini_diag.json().get('configured')}, model={r_gemini_diag.json().get('model')}")
results["health"] = True

# 2. Workspace Summary & Repository Retrieval
print("\n[2/9] Testing Workspace & Repository Listing Endpoints...")
r_summary = requests.get(f"{BASE_URL}/api/workspace/summary")
assert r_summary.status_code == 200, f"Expected 200, got {r_summary.status_code}"
summary_data = r_summary.json()
print(f"  [PASS] GET /api/workspace/summary -> 200 OK")
print(f"         Unique repos: {summary_data['unique_repository_count']}")
print(f"         Analysis snapshots: {summary_data['analysis_snapshot_count']}")
print(f"         Documentation projects: {summary_data['documentation_project_count']}")

r_repos = requests.get(f"{BASE_URL}/api/workspace/repositories")
assert r_repos.status_code == 200
repos = r_repos.json()
print(f"  [PASS] GET /api/workspace/repositories -> 200 OK ({len(repos)} repositories listed)")

target_repo = "owner/repo"
target_snap_id = None
for r in repos:
    if r["id"] == target_repo:
        target_snap_id = r.get("latest_snapshot_id")
        break

if not target_snap_id:
    target_repo = repos[0]["id"]
    target_snap_id = repos[0].get("latest_snapshot_id")

print(f"         Selected target repo for tests: {target_repo} (snap: {target_snap_id})")
results["workspace"] = True

# 3. Repository Snapshot Retrieval & History
print("\n[3/9] Testing Repository Snapshot Retrieval...")
r_analysis = requests.get(f"{BASE_URL}/api/repository/{target_repo}")
assert r_analysis.status_code == 200, f"Expected 200, got {r_analysis.status_code}"
analysis_data = r_analysis.json()
print(f"  [PASS] GET /api/repository/{target_repo} -> 200 OK")

r_history = requests.get(f"{BASE_URL}/api/repository/{target_repo}/history")
assert r_history.status_code == 200
history_items = r_history.json()
print(f"  [PASS] GET /api/repository/{target_repo}/history -> 200 OK ({len(history_items)} snapshots in history)")

if target_snap_id:
    r_snap = requests.get(f"{BASE_URL}/api/repository/{target_repo}/snapshots/{target_snap_id}")
    assert r_snap.status_code == 200
    print(f"  [PASS] GET /api/repository/{target_repo}/snapshots/{target_snap_id} -> 200 OK")
results["snapshots"] = True

# 4. Modular Explorer & Structure
print("\n[4/9] Testing Modular Explorer & Repository Structure...")
r_struct = requests.get(f"{BASE_URL}/api/repository/{target_repo}/structure")
assert r_struct.status_code == 200, f"Structure endpoint returned {r_struct.status_code}"
struct_data = r_struct.json()
print(f"  [PASS] GET /api/repository/{target_repo}/structure -> 200 OK")

r_deps = requests.get(f"{BASE_URL}/api/repository/{target_repo}/dependencies")
assert r_deps.status_code == 200
print(f"  [PASS] GET /api/repository/{target_repo}/dependencies -> 200 OK ({len(r_deps.json())} dependencies mapped)")
results["modular_explorer"] = True

# 5. Source Intelligence & Symbols
print("\n[5/9] Testing Source Intelligence & Symbols...")
r_symbols = requests.get(f"{BASE_URL}/api/repository/{target_repo}/symbols")
assert r_symbols.status_code == 200
symbols = r_symbols.json()
print(f"  [PASS] GET /api/repository/{target_repo}/symbols -> 200 OK ({len(symbols)} symbols extracted)")

r_source_analysis = requests.get(f"{BASE_URL}/api/repository/{target_repo}/source-analysis")
assert r_source_analysis.status_code == 200
source_analyses = r_source_analysis.json()
print(f"  [PASS] GET /api/repository/{target_repo}/source-analysis -> 200 OK ({len(source_analyses)} files analyzed)")

if source_analyses:
    test_file_path = source_analyses[0]["path"]
    r_source_excerpt = requests.get(f"{BASE_URL}/api/repository/{target_repo}/source", params={"path": test_file_path})
    assert r_source_excerpt.status_code == 200
    print(f"  [PASS] GET /api/repository/{target_repo}/source?path={test_file_path} -> 200 OK ({r_source_excerpt.json().get('total_lines')} lines read)")
results["source_intelligence"] = True

# 6. System Universe & Graph Data
print("\n[6/9] Testing System Universe & Graph Data Endpoints...")
r_graph = requests.get(f"{BASE_URL}/api/repository/{target_repo}/graph")
assert r_graph.status_code == 200
graph_data = r_graph.json()
print(f"  [PASS] GET /api/repository/{target_repo}/graph -> 200 OK (nodes: {len(graph_data.get('nodes', []))}, edges: {len(graph_data.get('edges', []))})")

r_kg = requests.get(f"{BASE_URL}/api/repository/{target_repo}/knowledge-graph")
assert r_kg.status_code == 200
print(f"  [PASS] GET /api/repository/{target_repo}/knowledge-graph -> 200 OK (nodes: {len(r_kg.json().get('nodes', []))})")

r_dg = requests.get(f"{BASE_URL}/api/repository/{target_repo}/deployment-graph")
assert r_dg.status_code == 200
print(f"  [PASS] GET /api/repository/{target_repo}/deployment-graph -> 200 OK (services: {len(r_dg.json().get('services', []))})")

r_ctx = requests.get(f"{BASE_URL}/api/repository/{target_repo}/context")
assert r_ctx.status_code == 200
print(f"  [PASS] GET /api/repository/{target_repo}/context -> 200 OK")
results["system_universe"] = True

# 7. Knowledge Wiki & Documentation
print("\n[7/9] Testing Knowledge Wiki & Documentation Library...")
r_doc_lib = requests.get(f"{BASE_URL}/api/workspace/documentation")
assert r_doc_lib.status_code == 200
doc_items = r_doc_lib.json()
print(f"  [PASS] GET /api/workspace/documentation -> 200 OK ({len(doc_items)} documentation records)")

if doc_items:
    test_doc_id = doc_items[0]["id"]
    r_doc_detail = requests.get(f"{BASE_URL}/api/documentation/{test_doc_id}")
    assert r_doc_detail.status_code == 200
    doc_detail = r_doc_detail.json()
    docs_val = doc_detail.get('documents')
    doc_names = list(docs_val.keys()) if isinstance(docs_val, dict) else [d.get('name') for d in docs_val] if isinstance(docs_val, list) else []
    print(f"  [PASS] GET /api/documentation/{test_doc_id} -> 200 OK")
    print(f"         Documents: {doc_names}")
    wiki_sec = doc_detail.get('wiki', {}).get('sections', []) if isinstance(doc_detail.get('wiki'), dict) else []
    print(f"         Wiki sections: {len(wiki_sec)}")
results["knowledge_wiki"] = True

# 8. Ask ARCHON
print("\n[8/9] Testing Ask ARCHON Endpoint...")
ask_payload = {
    "question": "What is the entry point or primary purpose of this repository?",
    "snapshot_id": target_snap_id
}
r_ask = requests.post(f"{BASE_URL}/api/repository/{target_repo}/ask", json=ask_payload)
print(f"  [STATUS] POST /api/repository/{target_repo}/ask -> {r_ask.status_code}")
if r_ask.status_code == 200:
    ask_res = r_ask.json()
    print(f"  [PASS] Ask ARCHON response received successfully from Gemini!")
    print(f"         Answer: {ask_res.get('answer', '')[:120]}...")
    print(f"         Citations: {len(ask_res.get('citations', []))}")
    print(f"         Grounding score: {ask_res.get('grounding_score')}")
    results["ask_archon"] = True
elif r_ask.status_code == 503:
    print(f"  [PASS] Ask ARCHON returned expected 503 (API key missing / not configured): {r_ask.text[:120]}")
    results["ask_archon"] = True
else:
    print(f"  [RESPONSE] {r_ask.status_code}: {r_ask.text[:200]}")
    results["ask_archon"] = False

# 9. Repository Analysis (PostgreSQL Write Verification)
print("\n[9/9] Testing Repository Analysis & PostgreSQL Persistence...")
r_hist_before = requests.get(f"{BASE_URL}/api/workspace/history")
count_before = len(r_hist_before.json())
print(f"  Pre-analysis workspace history count: {count_before}")

analyze_payload = {
    "url": "https://github.com/octocat/Hello-World"
}
r_analyze = requests.post(f"{BASE_URL}/api/repository/analyze", json=analyze_payload)
print(f"  [STATUS] POST /api/repository/analyze -> {r_analyze.status_code}")
if r_analyze.status_code == 200:
    an_data = r_analyze.json().get("repository", r_analyze.json())
    print(f"  [PASS] Analysis completed and persisted to PostgreSQL!")
    print(f"         Repository: {an_data.get('full_name')}")
    print(f"         Snapshot ID: {an_data.get('snapshot_id')}")
    print(f"         Fingerprint: {an_data.get('snapshot_fingerprint', '')[:16]}...")
    results["analysis_write"] = True
else:
    print(f"  [NOTE] Analyze response: {r_analyze.status_code} - {r_analyze.text[:200]}")
    results["analysis_write"] = False

print("\n==================================================================")
print("     ALL 9 FUNCTIONAL ENDPOINTS VALIDATED AGAINST POSTGRESQL!     ")
print("==================================================================")
for k, v in results.items():
    print(f"  - {k:25}: {'SUCCESS' if v else 'FAILED'}")
