import sqlite3
import psycopg
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.services.db.postgres_adapter import _parse_pg_url

pg_url = 'postgresql+psycopg://archon:Shivadarshan%402007@127.0.0.1:5433/archon'
conn_params = _parse_pg_url(pg_url)
conn_pg = psycopg.connect(**conn_params)
conn_root = sqlite3.connect('d:/ARCHON_CP/archon.db')
conn_back = sqlite3.connect('d:/ARCHON_CP/backend/archon.db')

print('=== REPOSITORY ANALYSES ===')
root_repos = {r[0]: r[1] for r in conn_root.execute('SELECT repository_id, updated_at FROM repository_analyses').fetchall()}
back_repos = {r[0]: r[1] for r in conn_back.execute('SELECT repository_id, updated_at FROM repository_analyses').fetchall()}
pg_repos = {r[0]: r[1] for r in conn_pg.execute('SELECT repository_id, updated_at FROM repository_analyses').fetchall()}

print('Root repos (7):', list(root_repos.keys()))
print('Backend repos (5):', list(back_repos.keys()))
print('Repos in Backend but not Root:', set(back_repos.keys()) - set(root_repos.keys()))
print('Repos in Root but not Backend:', set(root_repos.keys()) - set(back_repos.keys()))
print('Repos in PG not in (Root | Backend):', set(pg_repos.keys()) - (set(root_repos.keys()) | set(back_repos.keys())))

print('\n=== ANALYSIS SNAPSHOTS ===')
root_snaps = {r[0]: (r[1], r[2]) for r in conn_root.execute('SELECT snapshot_id, repository_id, fingerprint FROM analysis_snapshots').fetchall()}
back_snaps = {r[0]: (r[1], r[2]) for r in conn_back.execute('SELECT snapshot_id, repository_id, fingerprint FROM analysis_snapshots').fetchall()}
pg_snaps = {r[0]: (r[1], r[2]) for r in conn_pg.execute('SELECT snapshot_id, repository_id, fingerprint FROM analysis_snapshots').fetchall()}

print(f'Root count: {len(root_snaps)}, Backend count: {len(back_snaps)}, PG count: {len(pg_snaps)}')
print('Snapshots in Backend but not Root:', set(back_snaps.keys()) - set(root_snaps.keys()))
for sid in set(back_snaps.keys()) - set(root_snaps.keys()):
    print('  Backend unique:', sid, back_snaps[sid])

print('Snapshots in Root but not Backend:', len(set(root_snaps.keys()) - set(back_snaps.keys())))
print('Snapshots in PG not in (Root | Backend):', set(pg_snaps.keys()) - (set(root_snaps.keys()) | set(back_snaps.keys())))
for sid in set(pg_snaps.keys()) - (set(root_snaps.keys()) | set(back_snaps.keys())):
    print('  PG test snapshot:', sid, pg_snaps[sid])

print('Snapshots in (Root | Backend) not in PG:', (set(root_snaps.keys()) | set(back_snaps.keys())) - set(pg_snaps.keys()))
for sid in (set(root_snaps.keys()) | set(back_snaps.keys())) - set(pg_snaps.keys()):
    print('  Missing from PG:', sid)

print('\n=== DOCUMENTATION ===')
root_docs = {r[0]: (r[1], r[2]) for r in conn_root.execute('SELECT id, repository_id, status FROM documentation').fetchall()}
back_docs = {r[0]: (r[1], r[2]) for r in conn_back.execute('SELECT id, repository_id, status FROM documentation').fetchall()}
pg_docs = {r[0]: (r[1], r[2]) for r in conn_pg.execute('SELECT id, repository_id, status FROM documentation').fetchall()}
print(f'Root count: {len(root_docs)}, Backend count: {len(back_docs)}, PG count: {len(pg_docs)}')
print('Docs in PG not in (Root | Backend):', set(pg_docs.keys()) - (set(root_docs.keys()) | set(back_docs.keys())))

print('\n=== SYNTHESIS PASSES ===')
root_passes = conn_root.execute('SELECT count(*) FROM synthesis_passes').fetchone()[0]
back_passes = conn_back.execute('SELECT count(*) FROM synthesis_passes').fetchone()[0]
pg_passes = conn_pg.execute('SELECT count(*) FROM synthesis_passes').fetchone()[0]
print(f'Root: {root_passes}, Backend: {back_passes}, PG: {pg_passes}')
