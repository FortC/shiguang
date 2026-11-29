"""Shiguang Cloud — lightweight account & 1 GB per-user backup server.

Zero third-party dependencies (Python 3.8+ stdlib + sqlite3).
Stores per-user content-addressed deduplicated photo blobs and gzipped diary
snapshots on the release server with strict 1 GiB per-account quota control.
"""

__version__ = "1.0.0"

DEFAULT_QUOTA_BYTES = 1024 * 1024 * 1024  # 1 GiB
MAX_QUOTA_BYTES = 1024 * 1024 * 1024  # Hard cap: 1 GiB per account
MAX_BLOB_BYTES = 20 * 1024 * 1024  # 20 MiB per single blob
MAX_SNAPSHOT_JSON_BYTES = 32 * 1024 * 1024  # 32 MiB uncompressed metadata JSON
MAX_SNAPSHOTS_PER_USER = 20
TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 days
