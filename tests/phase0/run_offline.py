"""Run legacy API tests on disposable files and SQLite, outside the real checkout."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
# Run in a fresh interpreter before app.config can inspect any dotenv files.
TEST_PROCESS = """
import os
import socket
import sys

def deny_network(event, args):
    # Windows asyncio builds its wake-up pipe with a loopback socketpair.
    if (event == "socket.connect" and os.name == "nt"
            and sys._getframe(1).f_code is socket.socketpair.__code__
            and args[1][0] in ("127.0.0.1", "::1")):
        return
    if event == "socket.getaddrinfo" or (
        event == "socket.connect" and args[0].family in (socket.AF_INET, socket.AF_INET6)
    ):
        raise OSError("No network in Phase 0 baseline")

sys.addaudithook(deny_network)
sys.path.insert(0, os.getcwd())
import pytest

raise SystemExit(pytest.main([
    "-q", "-rfEs", "-p", "no:cacheprovider", "--tb=short",
    "--ignore=tests/test_migration_integrity.py",
    "--ignore=tests/test_postgres_adapter.py",
    "tests"
]))
"""


def main():
    with tempfile.TemporaryDirectory(prefix="archon-phase0-api-") as temp:
        base = Path(temp)
        for name in ("app", "tests", "scripts"):
            for source in (ROOT / "backend" / name).rglob("*.py"):
                target = base / source.relative_to(ROOT)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
        for name in ("backend/.env.example", "backend/requirements.txt", "backend/Dockerfile",
                     "compose.yaml", "render.yaml", "frontend/public/_redirects",
                     "frontend/vercel.json", "frontend/src/services/api.ts"):
            target = base / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        allowed = {"SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP", "COMSPEC", "PATHEXT",
                   "SYSTEMDRIVE", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"}
        env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
        env["PYTEST_DISABLE_PLUGIN_AUTOLOAD"] = "1"
        result = subprocess.run(
            [sys.executable, "-I", "-B", "-c", TEST_PROCESS],
            cwd=base / "backend", env=env, timeout=240,
        )
        return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
