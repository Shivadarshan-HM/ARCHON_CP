"""ARCHON CLI Script: Claim Legacy Unassigned Data

Usage:
    python -m app.scripts.claim_legacy_data --user-id <UUID> [--repo <owner/repo>] [--dry-run]
    python -m app.scripts.claim_legacy_data --user-id <UUID> --all [--dry-run]
"""

from __future__ import annotations

import argparse
import sys
from uuid import UUID

from app.config import get_settings
from app.services.db.postgres_adapter import PostgresAdapter


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Safely claim unassigned legacy ARCHON data for an authenticated user."
    )
    parser.add_argument(
        "--user-id",
        required=True,
        type=str,
        help="Target user UUID (from Supabase auth).",
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--repo",
        type=str,
        help="Specific repository full name to claim (e.g. 'pallets/flask').",
    )
    group.add_argument(
        "--all",
        action="store_true",
        help="Claim all unassigned legacy repositories.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulate the claim and display row counts without committing changes.",
    )
    parser.add_argument(
        "--yes",
        "-y",
        action="store_true",
        help="Confirm execution without interactive prompt.",
    )
    return parser.parse_args()


def claim_legacy_data(
    user_id_str: str,
    repo: str | None,
    claim_all: bool,
    dry_run: bool,
    yes: bool = False,
) -> int:
    try:
        user_uuid = UUID(user_id_str)
    except ValueError:
        print(f"Error: Invalid user UUID: '{user_id_str}'", file=sys.stderr)
        return 1

    settings = get_settings()
    if not settings.database_url.startswith("postgresql"):
        print("Error: Legacy data claiming requires a PostgreSQL database.", file=sys.stderr)
        return 1

    adapter = PostgresAdapter(settings.database_url)

    print(f"Connecting to database...")
    print(f"Target User ID : {user_uuid}")
    print(f"Scope          : {'ALL legacy repositories' if claim_all else f'Repository {repo}'}")
    print(f"Mode           : {'DRY RUN (no changes will be saved)' if dry_run else 'LIVE COMMIT'}")
    print("-" * 60)

    # Ensure personal workspace exists for the target user
    if not dry_run:
        ws = adapter.get_or_create_workspace(user_uuid)
        print(f"Target personal workspace: '{ws['name']}' (ID: {ws['id']})")

    with adapter.connect_context() as conn:
        # 1. Identify candidate repositories
        if claim_all:
            cursor = conn.execute(
                "SELECT repository_id FROM repository_analyses WHERE user_id IS NULL ORDER BY repository_id"
            )
        else:
            cursor = conn.execute(
                "SELECT repository_id FROM repository_analyses WHERE user_id IS NULL AND repository_id = %s",
                (repo,),
            )
        repos = [row["repository_id"] for row in cursor.fetchall()]

        if not repos:
            print("No unassigned legacy repositories found matching the criteria.")
            return 0

        print(f"Found {len(repos)} unassigned repository record(s): {', '.join(repos)}")
        print("-" * 60)

        total_claimed = {}
        tables = [
            ("repository_analyses", "repository_id"),
            ("analysis_snapshots", "repository_id"),
            ("documentation", "repository_id"),
            ("repository_snapshots", "repository_id"),
            ("synthesis_passes", "repository_id"),
        ]

        for repo_id in repos:
            print(f"Processing repository: {repo_id}")
            for table, col in tables:
                # Count matching unassigned rows
                cursor = conn.execute(
                    f"SELECT COUNT(*) AS c FROM {table} WHERE user_id IS NULL AND {col} = %s",
                    (repo_id,),
                )
                count = cursor.fetchone()["c"]
                total_claimed[table] = total_claimed.get(table, 0) + count

                if not dry_run and count > 0:
                    conn.execute(
                        f"UPDATE {table} SET user_id = %s WHERE user_id IS NULL AND {col} = %s",
                        (user_uuid, repo_id),
                    )
                print(f"  - {table:25s}: {count:5d} row(s) {'would be claimed' if dry_run else 'claimed'}")

        # Optional: source analysis cache claiming where not already cached for this user
        if claim_all:
            cache_query = """
                SELECT COUNT(*) AS c FROM source_analysis_cache sac
                WHERE sac.user_id IS NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM source_analysis_cache existing
                      WHERE existing.user_id = %s AND existing.cache_key = sac.cache_key
                  )
            """
            cursor = conn.execute(cache_query, (user_uuid,))
            cache_claimable = cursor.fetchone()["c"]
            if not dry_run and cache_claimable > 0:
                conn.execute(
                    """
                    UPDATE source_analysis_cache sac
                    SET user_id = %s
                    WHERE sac.user_id IS NULL
                      AND NOT EXISTS (
                          SELECT 1 FROM source_analysis_cache existing
                          WHERE existing.user_id = %s AND existing.cache_key = sac.cache_key
                      )
                    """,
                    (user_uuid, user_uuid),
                )
        else:
            # Only claim cache entries relevant to the selected repository
            cache_claimable = 0
            for repo_id in repos:
                cursor = conn.execute(
                    """
                    SELECT COUNT(*) AS c FROM source_analysis_cache sac
                    WHERE sac.user_id IS NULL
                      AND EXISTS (
                          SELECT 1 FROM analysis_snapshots a
                          WHERE a.repository_id = %s
                            AND POSITION(sac.cache_key IN a.source_files_json) > 0
                      )
                      AND NOT EXISTS (
                          SELECT 1 FROM source_analysis_cache existing
                          WHERE existing.user_id = %s AND existing.cache_key = sac.cache_key
                      )
                    """,
                    (repo_id, user_uuid),
                )
                cnt = cursor.fetchone()["c"]
                cache_claimable += cnt
                if not dry_run and cnt > 0:
                    conn.execute(
                        """
                        UPDATE source_analysis_cache sac
                        SET user_id = %s
                        WHERE sac.user_id IS NULL
                          AND EXISTS (
                              SELECT 1 FROM analysis_snapshots a
                              WHERE a.repository_id = %s
                                AND POSITION(sac.cache_key IN a.source_files_json) > 0
                          )
                          AND NOT EXISTS (
                              SELECT 1 FROM source_analysis_cache existing
                              WHERE existing.user_id = %s AND existing.cache_key = sac.cache_key
                          )
                        """,
                        (user_uuid, repo_id, user_uuid),
                    )

        print(f"  - {'source_analysis_cache':25s}: {cache_claimable:5d} row(s) {'would be claimed' if dry_run else 'claimed'}")
        total_claimed["source_analysis_cache"] = cache_claimable

        if dry_run:
            print("-" * 60)
            print("Dry run completed successfully. No changes were committed.")
            conn.rollback()
            return 0

        # Explicit confirmation safeguard before live commit
        if not yes:
            print("-" * 60)
            total_records = sum(total_claimed.values())
            try:
                confirm = input(
                    f"Are you sure you want to permanently assign {total_records} record(s) to user {user_uuid}? Type 'yes' to confirm: "
                ).strip().lower()
            except (EOFError, KeyboardInterrupt):
                confirm = "no"
            if confirm != "yes":
                print("Claiming operation aborted by user. No records were modified.")
                conn.rollback()
                return 0

        conn.commit()
        print("-" * 60)
        print("Transaction successfully committed! Summary of claimed records:")
        for table, count in total_claimed.items():
            print(f"  {table:25s}: {count}")

    return 0


def main() -> None:
    args = parse_args()
    code = claim_legacy_data(
        user_id_str=args.user_id,
        repo=args.repo,
        claim_all=args.all,
        dry_run=args.dry_run,
        yes=args.yes,
    )
    sys.exit(code)


if __name__ == "__main__":
    main()
