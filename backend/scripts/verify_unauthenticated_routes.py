"""Comprehensive Live Verification Script for ARCHON Supabase Auth & Multi-Tenancy Phase 2."""
import json
import urllib.request
import urllib.error
from uuid import UUID, uuid4
import time

BASE = "http://127.0.0.1:8000"

def test_unauthenticated_access():
    print("=" * 70)
    print("TEST 2: UNAUTHENTICATED ACCESS VERIFICATION (ALL ENDPOINTS)")
    print("=" * 70)
    
    # All 39 endpoints across the application
    test_cases = [
        # Public Endpoint
        ("GET",  "/api/health", 200, "Public health probe"),
        
        # Diagnostics
        ("GET",  "/api/health/gemini", 401, "User Gemini health"),
        ("GET",  "/api/diagnostics/gemini", 401, "Admin Gemini diagnostics"),
        
        # Workspace
        ("GET",  "/api/workspace/summary", 401, "Workspace summary"),
        ("GET",  "/api/workspace/repositories", 401, "Workspace repositories"),
        ("GET",  "/api/workspace/history", 401, "Workspace history"),
        ("GET",  "/api/workspace/documentation", 401, "Workspace documentation"),
        
        # Documentation
        ("POST", "/api/documentation/generate", 401, "Generate documentation"),
        ("GET",  "/api/documentation/by-snapshot/00000000-0000-0000-0000-000000000001", 401, "Doc by snapshot"),
        ("GET",  "/api/documentation/library", 401, "Documentation library"),
        ("GET",  "/api/documentation/00000000-0000-0000-0000-000000000001", 401, "Get documentation"),
        ("GET",  "/api/documentation/00000000-0000-0000-0000-000000000001/wiki", 401, "Doc wiki"),
        ("GET",  "/api/documentation/00000000-0000-0000-0000-000000000001/download", 401, "Doc download"),
        
        # Repository Routes
        ("POST", "/api/repository/analyze", 401, "Analyze repository"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001", 401, "Repo by ID"),
        ("GET",  "/api/repository/octocat/Hello-World", 401, "Repo by owner/name"),
        ("GET",  "/api/repository/octocat/Hello-World/snapshots/00000000-0000-0000-0000-000000000001", 401, "Snapshot by ID"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/history", 401, "Repo history by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/history", 401, "Repo history by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/structure", 401, "Structure by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/structure", 401, "Structure by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/source?file_path=README.md", 401, "Source by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/source?file_path=README.md", 401, "Source by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/source-analysis?file_path=main.py", 401, "Source analysis by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/source-analysis?file_path=main.py", 401, "Source analysis by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/symbols", 401, "Symbols by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/symbols", 401, "Symbols by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/dependencies", 401, "Dependencies by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/dependencies", 401, "Dependencies by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/graph", 401, "Graph by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/graph", 401, "Graph by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/context", 401, "Context by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/context", 401, "Context by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/knowledge-graph", 401, "Knowledge graph by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/knowledge-graph", 401, "Knowledge graph by owner/name"),
        ("GET",  "/api/repository/00000000-0000-0000-0000-000000000001/deployment-graph", 401, "Deployment graph by ID"),
        ("GET",  "/api/repository/octocat/Hello-World/deployment-graph", 401, "Deployment graph by owner/name"),
        ("POST", "/api/repository/00000000-0000-0000-0000-000000000001/ask", 401, "Ask Archon by ID"),
        ("POST", "/api/repository/octocat/Hello-World/ask", 401, "Ask Archon by owner/name"),
    ]

    all_passed = True
    for method, path, expected, desc in test_cases:
        url = BASE + path
        req = urllib.request.Request(
            url, 
            method=method, 
            headers={"Content-Type": "application/json"} if method == "POST" else {}
        )
        if method == "POST":
            req.data = b"{}"
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                status = resp.status
                body = resp.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            status = e.code
            body = e.read().decode("utf-8")
        except Exception as e:
            status = f"ERR: {e}"
            body = ""
        
        passed = (status == expected)
        if not passed:
            all_passed = False
        res_str = "PASS" if passed else "FAIL"
        print(f"[{res_str}] {method:4} {path:65} -> Status {status} ({desc})")

    print(f"\nTEST 2 TOTAL ENDPOINTS TESTED: {len(test_cases)}")
    print(f"TEST 2 FINAL RESULT: {'ALL PASS' if all_passed else 'FAILURES DETECTED'}\n")
    return all_passed

if __name__ == "__main__":
    test_unauthenticated_access()
