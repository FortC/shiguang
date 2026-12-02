"""Shiguang Cloud — lightweight account & per-user cloud backup server.

Zero third-party dependencies (Python 3.8+ stdlib + sqlite3).
Stores per-user content-addressed deduplicated photo blobs and gzipped diary
snapshots on the release server with flexible per-account quota control.
"""

from __future__ import annotations

__version__ = "1.1.0"

DEFAULT_QUOTA_BYTES = 1024 * 1024 * 1024  # 1 GiB default for new accounts
MAX_QUOTA_BYTES: int | None = None  # No 1 GiB hard cap; 0 means unlimited
MAX_SAFE_QUOTA_BYTES = 1024 * 1024 * 1024 * 1024 * 1024  # 1 PiB sanity guard (fits JS safe int & SQLite int64)
MAX_BLOB_BYTES = 20 * 1024 * 1024  # 20 MiB per single blob
MAX_SNAPSHOT_JSON_BYTES = 32 * 1024 * 1024  # 32 MiB uncompressed metadata JSON
MAX_SNAPSHOTS_PER_USER = 20
TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 days
