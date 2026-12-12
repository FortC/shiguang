"""HTTP server & SQLite storage engine for Shiguang account & cloud backup.

Runs behind Nginx on loopback (default 127.0.0.1:9445) on the release server.
"""

from __future__ import annotations

import argparse
import base64
from contextlib import contextmanager
import gzip
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import shutil
import sqlite3
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import (
    DEFAULT_QUOTA_BYTES,
    MAX_BLOB_BYTES,
    MAX_QUOTA_BYTES,
    MAX_SAFE_QUOTA_BYTES,
    MAX_SNAPSHOT_JSON_BYTES,
    MAX_SNAPSHOTS_PER_USER,
    TOKEN_TTL_SECONDS,
    __version__,
)

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
SHA256_RE = re.compile(r"^[a-f0-9]{64}$")
SNAP_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
PBKDF2_ROUNDS = 310_000


def utc_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def json_bytes(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def format_bytes(n: int) -> str:
    v = max(0, int(n))
    if v < 1024:
        return f"{v} B"
    if v < 1024 * 1024:
        return f"{v / 1024:.1f} KB"
    if v < 1024 * 1024 * 1024:
        return f"{v / (1024 * 1024):.1f} MB"
    if v < 1024 * 1024 * 1024 * 1024:
        return f"{v / (1024 * 1024 * 1024):.2f} GB"
    return f"{v / (1024 * 1024 * 1024 * 1024):.2f} TB"


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with tmp.open("xb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(str(tmp), str(path))
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def hash_password(password: str, rounds: int = PBKDF2_ROUNDS) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("ascii"), rounds)
    digest_b64 = base64.urlsafe_b64encode(dk).decode("ascii").rstrip("=")
    return f"pbkdf2_sha256${rounds}${salt}${digest_b64}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, rounds_s, salt, expected = encoded.split("$", 3)
        rounds = int(rounds_s)
        if scheme != "pbkdf2_sha256" or rounds < 100_000 or len(salt) < 16:
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("ascii"), rounds)
        actual_b64 = base64.urlsafe_b64encode(actual).decode("ascii").rstrip("=")
        return hmac.compare_digest(actual_b64, expected)
    except (AttributeError, UnicodeError, ValueError):
        return False


_DUMMY_HASH = hash_password("shiguang-dummy-timing-guard", rounds=100_000)


class ApiError(Exception):
    def __init__(self, status: int, message: str, code: str = "ERROR", extra: dict | None = None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.code = code
        self.extra = extra or {}


class CloudStore:
    """Thread-safe SQLite + filesystem store with per-user quota enforcement."""

    def __init__(self, data_dir: str | Path, secret: str):
        if not secret or len(secret) < 16:
            raise ValueError("SHIGUANG_CLOUD_SECRET must be at least 16 characters")
        self.root = Path(data_dir)
        self.root.mkdir(parents=True, exist_ok=True)
        self.users_root = self.root / "users"
        self.users_root.mkdir(parents=True, exist_ok=True)
        self.db_path = self.root / "cloud.sqlite"
        self.secret = secret.encode("utf-8")
        self._global_lock = threading.RLock()
        self._user_locks: dict[int, threading.RLock] = {}
        self._init_db()

    @contextmanager
    def _connect(self):
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA foreign_keys=ON")
            with conn:
                yield conn
        finally:
            conn.close()

    def _user_lock(self, user_id: int) -> threading.RLock:
        with self._global_lock:
            lock = self._user_locks.get(user_id)
            if lock is None:
                lock = threading.RLock()
                self._user_locks[user_id] = lock
            return lock

    def _init_db(self) -> None:
        with self._global_lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    nickname TEXT NOT NULL DEFAULT '',
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'user',
                    cloud_enabled INTEGER NOT NULL DEFAULT 0,
                    active INTEGER NOT NULL DEFAULT 1,
                    quota_bytes INTEGER NOT NULL DEFAULT 1073741824,
                    used_bytes INTEGER NOT NULL DEFAULT 0,
                    token_version INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    last_sync_at TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS blobs (
                    user_id INTEGER NOT NULL,
                    sha256 TEXT NOT NULL,
                    size INTEGER NOT NULL,
                    content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, sha256),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS snapshots (
                    id TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    note TEXT NOT NULL DEFAULT '',
                    device TEXT NOT NULL DEFAULT '',
                    app_version TEXT NOT NULL DEFAULT '',
                    records_count INTEGER NOT NULL DEFAULT 0,
                    photos_count INTEGER NOT NULL DEFAULT 0,
                    size INTEGER NOT NULL DEFAULT 0,
                    payload_sha256 TEXT NOT NULL,
                    blob_hashes_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_snapshots_user_created
                    ON snapshots (user_id, created_at DESC);
                """
            )

    @staticmethod
    def validate_username(username: object) -> str:
        if not isinstance(username, str) or not USERNAME_RE.fullmatch(username.strip()):
            raise ApiError(400, "账号需为 3-32 位字母、数字、点、下划线或短横线", "INVALID_USERNAME")
        return username.strip()

    @staticmethod
    def validate_password(password: object) -> str:
        if not isinstance(password, str) or len(password) < 6 or len(password) > 128:
            raise ApiError(400, "密码长度需为 6-128 位", "INVALID_PASSWORD")
        return password

    @staticmethod
    def validate_quota(quota_bytes: object) -> int:
        if isinstance(quota_bytes, bool) or not isinstance(quota_bytes, int):
            raise ApiError(400, "配额必须为整数（字节）", "INVALID_QUOTA")
        if quota_bytes == 0:
            return 0
        if quota_bytes < 1024 * 1024:
            raise ApiError(400, "单账号云端配额需为 0（不限）或不小于 1 MB", "INVALID_QUOTA")
        if quota_bytes > MAX_SAFE_QUOTA_BYTES:
            raise ApiError(400, "单账号云端配额超出有效范围", "INVALID_QUOTA")
        if MAX_QUOTA_BYTES is not None and quota_bytes > MAX_QUOTA_BYTES:
            raise ApiError(400, f"单账号云端配额不能超过 {format_bytes(MAX_QUOTA_BYTES)}", "INVALID_QUOTA")
        return quota_bytes

    def _remaining_bytes(self, quota: int, used: int) -> int:
        if quota <= 0:
            return int(shutil.disk_usage(self.root).free)
        return max(0, quota - used)

    def _serialize_user(self, row: sqlite3.Row, conn: sqlite3.Connection) -> dict:
        snap_count = conn.execute(
            "SELECT COUNT(*) FROM snapshots WHERE user_id = ?", (row["id"],)
        ).fetchone()[0]
        blob_count = conn.execute(
            "SELECT COUNT(*) FROM blobs WHERE user_id = ?", (row["id"],)
        ).fetchone()[0]
        used = int(row["used_bytes"])
        quota = int(row["quota_bytes"])
        return {
            "id": int(row["id"]),
            "username": row["username"],
            "nickname": row["nickname"] or row["username"],
            "role": row["role"],
            "cloud_enabled": bool(row["cloud_enabled"]),
            "active": bool(row["active"]),
            "quota_bytes": quota,
            "unlimited_quota": quota <= 0,
            "used_bytes": used,
            "remaining_bytes": self._remaining_bytes(quota, used),
            "snapshot_count": int(snap_count),
            "blob_count": int(blob_count),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "last_sync_at": row["last_sync_at"] or "",
        }

    # ---------------- Auth & Token ----------------

    def issue_token(self, user_row: sqlite3.Row) -> tuple[str, int]:
        now = int(time.time())
        exp = now + TOKEN_TTL_SECONDS
        claims = {
            "uid": int(user_row["id"]),
            "sub": user_row["username"],
            "role": user_row["role"],
            "tv": int(user_row["token_version"]),
            "iat": now,
            "exp": exp,
        }
        payload_b64 = base64.urlsafe_b64encode(json_bytes(claims)).decode("ascii").rstrip("=")
        signing_input = f"sg1.{payload_b64}"
        sig = hmac.new(self.secret, signing_input.encode("ascii"), hashlib.sha256).digest()
        sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
        return f"{signing_input}.{sig_b64}", exp

    def verify_token(self, token: str) -> sqlite3.Row | None:
        if not token or not token.startswith("sg1."):
            return None
        try:
            ver, payload_b64, sig_b64 = token.split(".", 2)
            if ver != "sg1":
                return None
            expected = hmac.new(self.secret, f"{ver}.{payload_b64}".encode("ascii"), hashlib.sha256).digest()
            supplied = base64.urlsafe_b64decode(sig_b64 + "=" * (-len(sig_b64) % 4))
            if not hmac.compare_digest(expected, supplied):
                return None
            claims = json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * (-len(payload_b64) % 4)))
            if int(claims.get("exp", 0)) <= int(time.time()):
                return None
            uid = int(claims.get("uid", 0))
            tv = int(claims.get("tv", -1))
        except (ValueError, TypeError, UnicodeError, json.JSONDecodeError):
            return None

        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
            if not row or not row["active"] or int(row["token_version"]) != tv:
                return None
            return row

    def seed_superadmin(self, username: str, password: str, nickname: str = "超级管理员") -> dict:
        username = self.validate_username(username)
        password = self.validate_password(password)
        now = utc_now()
        pw_hash = hash_password(password)
        with self._global_lock, self._connect() as conn:
            existing = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE users
                    SET password_hash = ?, role = 'superadmin', cloud_enabled = 1,
                        active = 1, updated_at = ?,
                        token_version = token_version + 1
                    WHERE id = ?
                    """,
                    (pw_hash, now, existing["id"]),
                )
                row = conn.execute("SELECT * FROM users WHERE id = ?", (existing["id"],)).fetchone()
                return self._serialize_user(row, conn)
            cur = conn.execute(
                """
                INSERT INTO users (username, nickname, password_hash, role, cloud_enabled, active,
                                   quota_bytes, used_bytes, token_version, created_at, updated_at)
                VALUES (?, ?, ?, 'superadmin', 1, 1, ?, 0, 1, ?, ?)
                """,
                (username, (nickname or username)[:32], pw_hash, DEFAULT_QUOTA_BYTES, now, now),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
            return self._serialize_user(row, conn)

    def register_user(self, username: str, password: str, nickname: str = "") -> dict:
        username = self.validate_username(username)
        password = self.validate_password(password)
        nick = (nickname.strip() if isinstance(nickname, str) else "")[:24] or username
        now = utc_now()
        pw_hash = hash_password(password)
        with self._global_lock, self._connect() as conn:
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                raise ApiError(409, "该账号已被注册", "USERNAME_EXISTS")
            cur = conn.execute(
                """
                INSERT INTO users (username, nickname, password_hash, role, cloud_enabled, active,
                                   quota_bytes, used_bytes, token_version, created_at, updated_at)
                VALUES (?, ?, ?, 'user', 0, 1, ?, 0, 1, ?, ?)
                """,
                (username, nick, pw_hash, DEFAULT_QUOTA_BYTES, now, now),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
            token, exp = self.issue_token(row)
            return {
                "access_token": token,
                "token_type": "Bearer",
                "expires_at": exp,
                "user": self._serialize_user(row, conn),
            }

    def login_user(self, username: str, password: str) -> dict:
        if not isinstance(username, str) or not isinstance(password, str):
            raise ApiError(400, "请输入账号和密码", "INVALID_INPUT")
        uname = username.strip()
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE username = ?", (uname,)).fetchone()
            if not row:
                verify_password(password, _DUMMY_HASH)
                raise ApiError(401, "账号或密码错误", "INVALID_CREDENTIALS")
            if not verify_password(password, row["password_hash"]):
                raise ApiError(401, "账号或密码错误", "INVALID_CREDENTIALS")
            if not row["active"]:
                raise ApiError(403, "该账号已被禁用，请联系管理员", "ACCOUNT_DISABLED")
            token, exp = self.issue_token(row)
            return {
                "access_token": token,
                "token_type": "Bearer",
                "expires_at": exp,
                "user": self._serialize_user(row, conn),
            }

    def logout_user(self, user_id: int) -> None:
        with self._global_lock, self._connect() as conn:
            conn.execute(
                "UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE id = ?",
                (utc_now(), user_id),
            )

    def get_user_profile(self, user_id: int) -> dict:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")
            return self._serialize_user(row, conn)

    def change_password(self, user_id: int, old_password: str, new_password: str) -> dict:
        new_password = self.validate_password(new_password)
        if not isinstance(old_password, str) or not old_password:
            raise ApiError(400, "请输入原密码", "INVALID_PASSWORD")
        with self._global_lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row or not verify_password(old_password, row["password_hash"]):
                raise ApiError(400, "原密码不正确", "WRONG_PASSWORD")
            conn.execute(
                """
                UPDATE users
                SET password_hash = ?, token_version = token_version + 1, updated_at = ?
                WHERE id = ?
                """,
                (hash_password(new_password), utc_now(), user_id),
            )
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            token, exp = self.issue_token(updated)
            return {
                "access_token": token,
                "token_type": "Bearer",
                "expires_at": exp,
                "user": self._serialize_user(updated, conn),
            }

    # ---------------- Admin Operations ----------------

    def admin_overview(self) -> dict:
        with self._connect() as conn:
            total_users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            active_users = conn.execute("SELECT COUNT(*) FROM users WHERE active = 1").fetchone()[0]
            cloud_users = conn.execute("SELECT COUNT(*) FROM users WHERE cloud_enabled = 1").fetchone()[0]
            total_used = conn.execute("SELECT COALESCE(SUM(used_bytes), 0) FROM users").fetchone()[0]
            total_snaps = conn.execute("SELECT COUNT(*) FROM snapshots").fetchone()[0]
            total_blobs = conn.execute("SELECT COUNT(*) FROM blobs").fetchone()[0]
        disk = shutil.disk_usage(self.root)
        return {
            "total_users": int(total_users),
            "active_users": int(active_users),
            "cloud_enabled_users": int(cloud_users),
            "total_used_bytes": int(total_used),
            "total_snapshots": int(total_snaps),
            "total_blobs": int(total_blobs),
            "default_quota_bytes": DEFAULT_QUOTA_BYTES,
            "server_disk_total": int(disk.total),
            "server_disk_free": int(disk.free),
        }

    def admin_list_users(self, query: str = "", cloud_filter: str = "all") -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM users ORDER BY CASE WHEN role='superadmin' THEN 0 ELSE 1 END, id DESC"
            ).fetchall()
            out = []
            q = query.strip().lower()
            for r in rows:
                if cloud_filter == "enabled" and not r["cloud_enabled"]:
                    continue
                if cloud_filter == "disabled" and r["cloud_enabled"]:
                    continue
                if q and q not in r["username"].lower() and q not in (r["nickname"] or "").lower():
                    continue
                out.append(self._serialize_user(r, conn))
            return out

    def admin_create_user(
        self,
        username: str,
        password: str,
        nickname: str = "",
        cloud_enabled: bool = False,
        quota_bytes: int = DEFAULT_QUOTA_BYTES,
    ) -> dict:
        username = self.validate_username(username)
        password = self.validate_password(password)
        quota = self.validate_quota(quota_bytes)
        nick = (nickname.strip() if isinstance(nickname, str) else "")[:24] or username
        now = utc_now()
        with self._global_lock, self._connect() as conn:
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                raise ApiError(409, "该账号已存在", "USERNAME_EXISTS")
            cur = conn.execute(
                """
                INSERT INTO users (username, nickname, password_hash, role, cloud_enabled, active,
                                   quota_bytes, used_bytes, token_version, created_at, updated_at)
                VALUES (?, ?, ?, 'user', ?, 1, ?, 0, 1, ?, ?)
                """,
                (username, nick, hash_password(password), 1 if cloud_enabled else 0, quota, now, now),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
            return self._serialize_user(row, conn)

    def admin_update_user(self, target_id: int, patch: dict) -> dict:
        if not isinstance(patch, dict):
            raise ApiError(400, "无效的更新内容", "INVALID_INPUT")
        with self._global_lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            if not row:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")
            is_super = row["role"] == "superadmin"
            fields: list[str] = []
            params: list = []

            if "cloud_enabled" in patch:
                val = bool(patch["cloud_enabled"])
                if is_super and not val:
                    raise ApiError(400, "超级管理员不可关闭云端保存权限", "PROTECTED_SUPERADMIN")
                fields.append("cloud_enabled = ?")
                params.append(1 if val else 0)

            if "active" in patch:
                val = bool(patch["active"])
                if is_super and not val:
                    raise ApiError(400, "超级管理员账号不可禁用", "PROTECTED_SUPERADMIN")
                fields.append("active = ?")
                params.append(1 if val else 0)
                if not val:
                    fields.append("token_version = token_version + 1")

            if "nickname" in patch and isinstance(patch["nickname"], str):
                fields.append("nickname = ?")
                params.append(patch["nickname"].strip()[:24] or row["username"])

            if "quota_bytes" in patch:
                quota = self.validate_quota(patch["quota_bytes"])
                fields.append("quota_bytes = ?")
                params.append(quota)

            if "password" in patch and patch["password"] is not None and patch["password"] != "":
                new_pw = self.validate_password(patch["password"])
                fields.append("password_hash = ?")
                params.append(hash_password(new_pw))
                fields.append("token_version = token_version + 1")

            if fields:
                fields.append("updated_at = ?")
                params.append(utc_now())
                params.append(target_id)
                conn.execute(f"UPDATE users SET {', '.join(fields)} WHERE id = ?", params)

            updated = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            return self._serialize_user(updated, conn)

    def admin_clear_user_cloud_data(self, target_id: int) -> dict:
        lock = self._user_lock(target_id)
        with lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            if not row:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")
            conn.execute("DELETE FROM snapshots WHERE user_id = ?", (target_id,))
            conn.execute("DELETE FROM blobs WHERE user_id = ?", (target_id,))
            conn.execute(
                "UPDATE users SET used_bytes = 0, last_sync_at = '', updated_at = ? WHERE id = ?",
                (utc_now(), target_id),
            )
            user_dir = self._user_dir(target_id)
            if user_dir.exists():
                shutil.rmtree(user_dir, ignore_errors=True)
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            return self._serialize_user(updated, conn)

    def admin_delete_user(self, target_id: int) -> dict:
        lock = self._user_lock(target_id)
        with self._global_lock, lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            if not row:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")
            if row["role"] == "superadmin":
                raise ApiError(400, "超级管理员账号不可删除", "PROTECTED_SUPERADMIN")
            username = row["username"]
            conn.execute("DELETE FROM users WHERE id = ?", (target_id,))
            user_dir = self._user_dir(target_id)
            if user_dir.exists():
                shutil.rmtree(user_dir, ignore_errors=True)
            return {"deleted": True, "id": target_id, "username": username}

    # ---------------- Cloud Storage (Per-User Quota) ----------------

    def _user_dir(self, user_id: int) -> Path:
        return self.users_root / str(int(user_id))

    def _blob_path(self, user_id: int, sha256_hex: str) -> Path:
        if not isinstance(sha256_hex, str) or not SHA256_RE.fullmatch(sha256_hex):
            raise ApiError(400, "无效的内容哈希", "INVALID_HASH")
        return self._user_dir(user_id) / "blobs" / sha256_hex[:2] / sha256_hex

    def _snapshot_path(self, user_id: int, snap_id: str) -> Path:
        if not isinstance(snap_id, str) or not SNAP_ID_RE.fullmatch(snap_id):
            raise ApiError(400, "无效的快照标识", "INVALID_SNAPSHOT_ID")
        return self._user_dir(user_id) / "snapshots" / f"{snap_id}.json.gz"

    def _recalc_used_bytes(self, conn: sqlite3.Connection, user_id: int) -> int:
        blob_sum = conn.execute(
            "SELECT COALESCE(SUM(size), 0) FROM blobs WHERE user_id = ?", (user_id,)
        ).fetchone()[0]
        snap_sum = conn.execute(
            "SELECT COALESCE(SUM(size), 0) FROM snapshots WHERE user_id = ?", (user_id,)
        ).fetchone()[0]
        total = int(blob_sum) + int(snap_sum)
        conn.execute("UPDATE users SET used_bytes = ? WHERE id = ?", (total, user_id))
        return total

    def _gc_orphan_blobs(self, conn: sqlite3.Connection, user_id: int, grace_seconds: int = 0) -> dict:
        referenced: set[str] = set()
        for row in conn.execute("SELECT blob_hashes_json FROM snapshots WHERE user_id = ?", (user_id,)):
            try:
                hashes = json.loads(row["blob_hashes_json"] or "[]")
                if isinstance(hashes, list):
                    referenced.update(h for h in hashes if isinstance(h, str))
            except json.JSONDecodeError:
                pass

        cutoff_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - grace_seconds))
        removed_count = 0
        freed_bytes = 0
        rows = conn.execute(
            "SELECT sha256, size, created_at FROM blobs WHERE user_id = ?", (user_id,)
        ).fetchall()
        for row in rows:
            sha = row["sha256"]
            if sha in referenced:
                continue
            if grace_seconds > 0 and row["created_at"] > cutoff_iso:
                continue
            p = self._blob_path(user_id, sha)
            if p.exists():
                try:
                    p.unlink()
                except OSError:
                    pass
            conn.execute("DELETE FROM blobs WHERE user_id = ? AND sha256 = ?", (user_id, sha))
            removed_count += 1
            freed_bytes += int(row["size"])
        used_after = self._recalc_used_bytes(conn, user_id)
        return {
            "removed_blobs": removed_count,
            "freed_bytes": freed_bytes,
            "used_bytes": used_after,
        }

    def cloud_status(self, user_id: int) -> dict:
        with self._connect() as conn:
            user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not user_row:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")
            snaps = [
                {
                    "id": r["id"],
                    "note": r["note"],
                    "device": r["device"],
                    "app_version": r["app_version"],
                    "records_count": int(r["records_count"]),
                    "photos_count": int(r["photos_count"]),
                    "size": int(r["size"]),
                    "payload_sha256": r["payload_sha256"],
                    "created_at": r["created_at"],
                }
                for r in conn.execute(
                    "SELECT * FROM snapshots WHERE user_id = ? ORDER BY created_at DESC",
                    (user_id,),
                ).fetchall()
            ]
            return {
                "user": self._serialize_user(user_row, conn),
                "snapshots": snaps,
                "max_snapshots": MAX_SNAPSHOTS_PER_USER,
            }

    def check_blobs(self, user_id: int, hashes: list[str]) -> dict:
        if not isinstance(hashes, list) or len(hashes) > 10_000:
            raise ApiError(400, "hashes 必须为不超过 10000 项的数组", "INVALID_INPUT")
        clean: list[str] = []
        seen: set[str] = set()
        for h in hashes:
            if not isinstance(h, str) or not SHA256_RE.fullmatch(h):
                raise ApiError(400, "包含无效的 SHA-256 哈希", "INVALID_HASH")
            if h not in seen:
                seen.add(h)
                clean.append(h)

        with self._connect() as conn:
            existing_set: set[str] = set()
            for i in range(0, len(clean), 400):
                batch = clean[i : i + 400]
                placeholders = ",".join("?" for _ in batch)
                rows = conn.execute(
                    f"SELECT sha256 FROM blobs WHERE user_id = ? AND sha256 IN ({placeholders})",
                    [user_id, *batch],
                ).fetchall()
                for r in rows:
                    if self._blob_path(user_id, r["sha256"]).is_file():
                        existing_set.add(r["sha256"])

        existing = [h for h in clean if h in existing_set]
        missing = [h for h in clean if h not in existing_set]
        return {"existing": existing, "missing": missing}

    def put_blob(self, user_id: int, sha256_hex: str, data: bytes, content_type: str = "") -> dict:
        if not SHA256_RE.fullmatch(sha256_hex):
            raise ApiError(400, "无效的内容哈希", "INVALID_HASH")
        if len(data) == 0 or len(data) > MAX_BLOB_BYTES:
            raise ApiError(400, "单个媒体文件大小需在 1 B 至 20 MB 之间", "INVALID_BLOB_SIZE")
        actual = hashlib.sha256(data).hexdigest()
        if actual != sha256_hex:
            raise ApiError(400, "文件内容 SHA-256 校验失败", "HASH_MISMATCH")

        ct = (content_type or "application/octet-stream").split(";")[0].strip()[:80]
        lock = self._user_lock(user_id)
        with lock, self._connect() as conn:
            user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not user:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")
            path = self._blob_path(user_id, sha256_hex)
            existing = conn.execute(
                "SELECT size FROM blobs WHERE user_id = ? AND sha256 = ?", (user_id, sha256_hex)
            ).fetchone()
            if existing and path.is_file() and path.stat().st_size == len(data):
                return {
                    "sha256": sha256_hex,
                    "size": len(data),
                    "deduplicated": True,
                    "used_bytes": int(user["used_bytes"]),
                    "quota_bytes": int(user["quota_bytes"]),
                }

            used = self._recalc_used_bytes(conn, user_id)
            quota = int(user["quota_bytes"])
            if quota > 0 and used + len(data) > quota:
                raise ApiError(
                    413,
                    f"云端存储空间不足（当前配额 {format_bytes(quota)}），请先清理旧备份或联系管理员扩容",
                    "QUOTA_EXCEEDED",
                    {
                        "used_bytes": used,
                        "quota_bytes": quota,
                        "incoming_bytes": len(data),
                    },
                )

            atomic_write(path, data)
            conn.execute(
                """
                INSERT OR REPLACE INTO blobs (user_id, sha256, size, content_type, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (user_id, sha256_hex, len(data), ct, utc_now()),
            )
            used_after = self._recalc_used_bytes(conn, user_id)
            return {
                "sha256": sha256_hex,
                "size": len(data),
                "deduplicated": False,
                "used_bytes": used_after,
                "quota_bytes": quota,
            }

    def get_blob(self, user_id: int, sha256_hex: str) -> tuple[bytes, str]:
        path = self._blob_path(user_id, sha256_hex)
        with self._connect() as conn:
            row = conn.execute(
                "SELECT content_type FROM blobs WHERE user_id = ? AND sha256 = ?",
                (user_id, sha256_hex),
            ).fetchone()
            if not row or not path.is_file():
                raise ApiError(404, "云端图片块不存在", "BLOB_NOT_FOUND")
            return path.read_bytes(), row["content_type"] or "application/octet-stream"

    def commit_snapshot(self, user_id: int, body: dict) -> dict:
        if not isinstance(body, dict):
            raise ApiError(400, "快照格式不正确", "INVALID_SNAPSHOT")
        records = body.get("records")
        if not isinstance(records, list):
            raise ApiError(400, "缺少记录列表", "INVALID_SNAPSHOT")

        note = str(body.get("note") or "").strip()[:120]
        device = str(body.get("device") or "").strip()[:80]
        app_version = str(body.get("app_version") or "").strip()[:32]
        settings = body.get("settings") if isinstance(body.get("settings"), dict) else {}

        referenced_hashes: set[str] = set()
        photos_count = 0
        videos_count = 0
        for rec in records:
            if not isinstance(rec, dict):
                continue
            # 照片与视频都是 blob 引用；视频不进 referenced_hashes 的话，
            # 裁剪旧快照时 _gc_orphan_blobs 会把它们当孤儿块回收掉。
            for field in ("photos", "videos"):
                items = rec.get(field)
                if not isinstance(items, list):
                    continue
                for item in items:
                    if field == "photos":
                        photos_count += 1
                    else:
                        videos_count += 1
                    if isinstance(item, str) and item.startswith("blob:"):
                        h = item[5:]
                        if not SHA256_RE.fullmatch(h):
                            raise ApiError(400, "快照包含无效的图片块引用", "INVALID_HASH")
                        referenced_hashes.add(h)
        avatar = settings.get("avatar")
        if isinstance(avatar, str) and avatar.startswith("blob:"):
            h = avatar[5:]
            if not SHA256_RE.fullmatch(h):
                raise ApiError(400, "快照包含无效的头像块引用", "INVALID_HASH")
            referenced_hashes.add(h)

        payload_obj = {
            "app": "shiguang",
            "schema": 3,
            "app_version": app_version,
            "note": note,
            "device": device,
            "created_at": utc_now(),
            "records": records,
            "settings": settings,
        }
        raw_json = json_bytes(payload_obj)
        payload_sha = hashlib.sha256(raw_json).hexdigest()
        compressed = gzip.compress(raw_json, compresslevel=6)

        snap_id = f"snap_{time.strftime('%Y%m%d%H%M%S', time.gmtime())}_{secrets.token_hex(4)}"
        lock = self._user_lock(user_id)
        with lock, self._connect() as conn:
            user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not user:
                raise ApiError(404, "账号不存在", "USER_NOT_FOUND")

            if referenced_hashes:
                missing: list[str] = []
                ref_list = sorted(referenced_hashes)
                for i in range(0, len(ref_list), 400):
                    batch = ref_list[i : i + 400]
                    placeholders = ",".join("?" for _ in batch)
                    found = {
                        r["sha256"]
                        for r in conn.execute(
                            f"SELECT sha256 FROM blobs WHERE user_id = ? AND sha256 IN ({placeholders})",
                            [user_id, *batch],
                        ).fetchall()
                    }
                    for h in batch:
                        if h not in found or not self._blob_path(user_id, h).is_file():
                            missing.append(h)
                if missing:
                    raise ApiError(
                        400,
                        "部分图片尚未上传到云端，请重试同步",
                        "MISSING_BLOBS",
                        {"missing": missing[:50]},
                    )

            used = self._recalc_used_bytes(conn, user_id)
            quota = int(user["quota_bytes"])
            if quota > 0 and used + len(compressed) > quota:
                raise ApiError(
                    413,
                    f"云端存储空间不足（当前配额 {format_bytes(quota)}），请先清理旧备份或联系管理员扩容",
                    "QUOTA_EXCEEDED",
                    {"used_bytes": used, "quota_bytes": quota, "incoming_bytes": len(compressed)},
                )

            now = utc_now()
            snap_path = self._snapshot_path(user_id, snap_id)
            atomic_write(snap_path, compressed)
            conn.execute(
                """
                INSERT INTO snapshots
                    (id, user_id, note, device, app_version, records_count, photos_count,
                     size, payload_sha256, blob_hashes_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    snap_id,
                    user_id,
                    note,
                    device,
                    app_version,
                    len(records),
                    photos_count,
                    len(compressed),
                    payload_sha,
                    json.dumps(sorted(referenced_hashes)),
                    now,
                ),
            )

            # Prune snapshots beyond retention limit
            old_rows = conn.execute(
                """
                SELECT id FROM snapshots
                WHERE user_id = ?
                ORDER BY created_at DESC
                LIMIT -1 OFFSET ?
                """,
                (user_id, MAX_SNAPSHOTS_PER_USER),
            ).fetchall()
            for old in old_rows:
                p = self._snapshot_path(user_id, old["id"])
                if p.exists():
                    try:
                        p.unlink()
                    except OSError:
                        pass
                conn.execute("DELETE FROM snapshots WHERE id = ? AND user_id = ?", (old["id"], user_id))

            if old_rows:
                self._gc_orphan_blobs(conn, user_id, grace_seconds=3600)

            used_after = self._recalc_used_bytes(conn, user_id)
            conn.execute(
                "UPDATE users SET last_sync_at = ?, updated_at = ? WHERE id = ?",
                (now, now, user_id),
            )
            return {
                "snapshot": {
                    "id": snap_id,
                    "note": note,
                    "device": device,
                    "app_version": app_version,
                    "records_count": len(records),
                    "photos_count": photos_count,
                    "videos_count": videos_count,
                    "size": len(compressed),
                    "payload_sha256": payload_sha,
                    "created_at": now,
                },
                "used_bytes": used_after,
                "quota_bytes": quota,
                "remaining_bytes": self._remaining_bytes(quota, used_after),
            }

    def get_snapshot(self, user_id: int, snap_id: str) -> dict:
        path = self._snapshot_path(user_id, snap_id)
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM snapshots WHERE id = ? AND user_id = ?", (snap_id, user_id)
            ).fetchone()
            if not row or not path.is_file():
                raise ApiError(404, "云端备份快照不存在", "SNAPSHOT_NOT_FOUND")
        raw = gzip.decompress(path.read_bytes())
        payload = json.loads(raw.decode("utf-8"))
        return {
            "id": row["id"],
            "note": row["note"],
            "device": row["device"],
            "app_version": row["app_version"],
            "records_count": int(row["records_count"]),
            "photos_count": int(row["photos_count"]),
            "created_at": row["created_at"],
            "payload": payload,
        }

    def delete_snapshot(self, user_id: int, snap_id: str) -> dict:
        path = self._snapshot_path(user_id, snap_id)
        lock = self._user_lock(user_id)
        with lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM snapshots WHERE id = ? AND user_id = ?", (snap_id, user_id)
            ).fetchone()
            if not row:
                raise ApiError(404, "云端备份快照不存在", "SNAPSHOT_NOT_FOUND")
            if path.exists():
                try:
                    path.unlink()
                except OSError:
                    pass
            conn.execute("DELETE FROM snapshots WHERE id = ? AND user_id = ?", (snap_id, user_id))
            gc = self._gc_orphan_blobs(conn, user_id, grace_seconds=0)
            user = conn.execute("SELECT quota_bytes FROM users WHERE id = ?", (user_id,)).fetchone()
            quota = int(user["quota_bytes"]) if user else DEFAULT_QUOTA_BYTES
            return {
                "deleted": True,
                "id": snap_id,
                "removed_blobs": gc["removed_blobs"],
                "freed_bytes": gc["freed_bytes"] + int(row["size"]),
                "used_bytes": gc["used_bytes"],
                "quota_bytes": quota,
                "remaining_bytes": self._remaining_bytes(quota, gc["used_bytes"]),
            }

    def run_user_gc(self, user_id: int) -> dict:
        lock = self._user_lock(user_id)
        with lock, self._connect() as conn:
            gc = self._gc_orphan_blobs(conn, user_id, grace_seconds=0)
            user = conn.execute("SELECT quota_bytes FROM users WHERE id = ?", (user_id,)).fetchone()
            quota = int(user["quota_bytes"]) if user else DEFAULT_QUOTA_BYTES
            return {
                **gc,
                "quota_bytes": quota,
                "remaining_bytes": self._remaining_bytes(quota, gc["used_bytes"]),
            }


class CloudHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, addr, handler_cls, store: CloudStore):
        super().__init__(addr, handler_cls)
        self.store = store
        self.rate_lock = threading.Lock()
        self.login_failures: dict[str, list[float]] = {}
        self.register_hits: dict[str, list[float]] = {}


class CloudHandler(BaseHTTPRequestHandler):
    server_version = f"ShiguangCloud/{__version__}"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        logging.info("%s %s", self.client_ip(), fmt % args)

    def client_ip(self) -> str:
        peer = self.client_address[0]
        if peer in ("127.0.0.1", "::1"):
            forwarded = self.headers.get("X-Real-IP", "") or self.headers.get("X-Forwarded-For", "").split(",")[0].strip()
            if forwarded and re.fullmatch(r"[0-9a-fA-F:.]+", forwarded):
                return forwarded
        return peer

    def _cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Expose-Headers", "X-Content-SHA256, Content-Length")

    def respond_json(self, status: int, value: dict, head_only: bool = False) -> None:
        body = json_bytes(value)
        self.send_response(status)
        self._cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def respond_binary(self, status: int, data: bytes, content_type: str, sha256_hex: str, head_only: bool = False) -> None:
        self.send_response(status)
        self._cors_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-SHA256", sha256_hex)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "private, max-age=31536000, immutable")
        self.end_headers()
        if not head_only:
            self.wfile.write(data)

    def read_body(self, limit: int) -> bytes:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError(400, "无效的 Content-Length", "INVALID_LENGTH")
        if length < 0 or length > limit:
            raise ApiError(413, "请求体超出大小限制", "PAYLOAD_TOO_LARGE")
        if length == 0:
            return b""
        data = self.rfile.read(length)
        if len(data) != length:
            raise ApiError(400, "请求体不完整", "INCOMPLETE_BODY")
        return data

    def read_json(self, limit: int = 65536) -> dict:
        raw = self.read_body(limit)
        if not raw:
            return {}
        try:
            obj = json.loads(raw.decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError):
            raise ApiError(400, "JSON 格式不正确", "INVALID_JSON")
        if not isinstance(obj, dict):
            raise ApiError(400, "请求体必须为 JSON 对象", "INVALID_JSON")
        return obj

    def require_user(self) -> sqlite3.Row:
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            raise ApiError(401, "请先登录账号", "UNAUTHORIZED")
        user = self.server.store.verify_token(auth[7:].strip())
        if not user:
            raise ApiError(401, "登录状态已失效，请重新登录", "TOKEN_EXPIRED")
        return user

    def require_cloud_user(self) -> sqlite3.Row:
        user = self.require_user()
        if not user["cloud_enabled"]:
            raise ApiError(403, "当前账号尚未开通云端保存功能，请联系管理员开通", "CLOUD_DISABLED")
        return user

    def require_superadmin(self) -> sqlite3.Row:
        user = self.require_user()
        if user["role"] != "superadmin":
            raise ApiError(403, "仅超级管理员可访问该接口", "FORBIDDEN")
        return user

    def _check_login_rate(self, ip: str) -> None:
        now = time.time()
        with self.server.rate_lock:
            hits = [t for t in self.server.login_failures.get(ip, []) if now - t < 900]
            self.server.login_failures[ip] = hits
            if len(hits) >= 10:
                raise ApiError(429, "登录失败次数过多，请 15 分钟后再试", "RATE_LIMITED")

    def _record_login_failure(self, ip: str) -> None:
        now = time.time()
        with self.server.rate_lock:
            hits = [t for t in self.server.login_failures.get(ip, []) if now - t < 900]
            hits.append(now)
            self.server.login_failures[ip] = hits

    def _clear_login_failure(self, ip: str) -> None:
        with self.server.rate_lock:
            self.server.login_failures.pop(ip, None)

    def _check_register_rate(self, ip: str) -> None:
        now = time.time()
        with self.server.rate_lock:
            hits = [t for t in self.server.register_hits.get(ip, []) if now - t < 3600]
            if len(hits) >= 15:
                self.server.register_hits[ip] = hits
                raise ApiError(429, "注册过于频繁，请稍后再试", "RATE_LIMITED")
            hits.append(now)
            self.server.register_hits[ip] = hits

    def handle_request(self) -> None:
        self.connection.settimeout(120)
        if self.command == "OPTIONS":
            self.send_response(204)
            self._cors_headers()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        store: CloudStore = self.server.store
        parsed = urlsplit(self.path)
        query = parse_qs(parsed.query)
        parts = [unquote(seg) for seg in parsed.path.strip("/").split("/") if seg]
        is_head = self.command == "HEAD"

        try:
            # Built-in Web Admin Console (static UI; all mutations require superadmin Bearer token)
            if self.command in ("GET", "HEAD") and parts in ([], ["admin"]):
                html_path = Path(__file__).parent / "web" / "index.html"
                body = html_path.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header(
                    "Content-Security-Policy",
                    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
                )
                self.end_headers()
                if not is_head:
                    self.wfile.write(body)
                return

            # Health
            if self.command in ("GET", "HEAD") and parts in (["health"], ["v1", "health"]):
                return self.respond_json(
                    200,
                    {
                        "status": "ok",
                        "service": "shiguang-cloud",
                        "version": __version__,
                        "default_quota_bytes": DEFAULT_QUOTA_BYTES,
                    },
                    head_only=is_head,
                )

            # Auth endpoints
            if self.command == "POST" and parts == ["v1", "auth", "register"]:
                self._check_register_rate(self.client_ip())
                data = self.read_json(8192)
                result = store.register_user(
                    data.get("username", ""),
                    data.get("password", ""),
                    data.get("nickname", ""),
                )
                return self.respond_json(201, result)

            if self.command == "POST" and parts == ["v1", "auth", "login"]:
                ip = self.client_ip()
                self._check_login_rate(ip)
                data = self.read_json(8192)
                try:
                    result = store.login_user(data.get("username", ""), data.get("password", ""))
                except ApiError as exc:
                    if exc.status == 401:
                        self._record_login_failure(ip)
                    raise
                self._clear_login_failure(ip)
                return self.respond_json(200, result)

            if self.command == "POST" and parts == ["v1", "auth", "logout"]:
                user = self.require_user()
                self.read_body(1024)
                store.logout_user(int(user["id"]))
                return self.respond_json(200, {"logged_out": True})

            if self.command == "GET" and parts == ["v1", "auth", "me"]:
                user = self.require_user()
                return self.respond_json(200, {"user": store.get_user_profile(int(user["id"]))})

            if self.command == "POST" and parts == ["v1", "auth", "change-password"]:
                user = self.require_user()
                data = self.read_json(8192)
                result = store.change_password(
                    int(user["id"]),
                    data.get("old_password", ""),
                    data.get("new_password", ""),
                )
                return self.respond_json(200, result)

            # Cloud storage endpoints (require cloud_enabled)
            if self.command == "GET" and parts == ["v1", "cloud", "status"]:
                user = self.require_user()
                return self.respond_json(200, store.cloud_status(int(user["id"])))

            if self.command == "POST" and parts == ["v1", "cloud", "blobs", "check"]:
                user = self.require_cloud_user()
                data = self.read_json(2 * 1024 * 1024)
                return self.respond_json(200, store.check_blobs(int(user["id"]), data.get("hashes", [])))

            if len(parts) == 4 and parts[:3] == ["v1", "cloud", "blobs"]:
                sha = parts[3]
                if self.command == "PUT":
                    user = self.require_cloud_user()
                    raw = self.read_body(MAX_BLOB_BYTES)
                    ct = self.headers.get("Content-Type", "application/octet-stream")
                    return self.respond_json(200, store.put_blob(int(user["id"]), sha, raw, ct))
                if self.command in ("GET", "HEAD"):
                    user = self.require_cloud_user()
                    data, ct = store.get_blob(int(user["id"]), sha)
                    return self.respond_binary(200, data, ct, sha, head_only=is_head)

            if self.command == "GET" and parts == ["v1", "cloud", "snapshots"]:
                user = self.require_user()
                return self.respond_json(200, store.cloud_status(int(user["id"])))

            if self.command == "POST" and parts == ["v1", "cloud", "snapshots"]:
                user = self.require_cloud_user()
                data = self.read_json(MAX_SNAPSHOT_JSON_BYTES)
                return self.respond_json(201, store.commit_snapshot(int(user["id"]), data))

            if len(parts) == 4 and parts[:3] == ["v1", "cloud", "snapshots"]:
                snap_id = parts[3]
                if self.command == "GET":
                    user = self.require_cloud_user()
                    return self.respond_json(200, store.get_snapshot(int(user["id"]), snap_id))
                if self.command == "DELETE":
                    user = self.require_cloud_user()
                    return self.respond_json(200, store.delete_snapshot(int(user["id"]), snap_id))

            if self.command == "POST" and parts == ["v1", "cloud", "gc"]:
                user = self.require_cloud_user()
                self.read_body(1024)
                return self.respond_json(200, store.run_user_gc(int(user["id"])))

            # Superadmin endpoints
            if self.command == "GET" and parts == ["v1", "admin", "overview"]:
                self.require_superadmin()
                return self.respond_json(200, store.admin_overview())

            if parts == ["v1", "admin", "users"]:
                self.require_superadmin()
                if self.command == "GET":
                    q = (query.get("q") or [""])[0]
                    cf = (query.get("cloud") or ["all"])[0]
                    return self.respond_json(200, {"users": store.admin_list_users(q, cf)})
                if self.command == "POST":
                    data = self.read_json(8192)
                    raw_quota = data.get("quota_bytes", DEFAULT_QUOTA_BYTES)
                    if raw_quota is None:
                        raw_quota = DEFAULT_QUOTA_BYTES
                    created = store.admin_create_user(
                        data.get("username", ""),
                        data.get("password", ""),
                        data.get("nickname", ""),
                        bool(data.get("cloud_enabled", False)),
                        raw_quota,
                    )
                    return self.respond_json(201, {"user": created})

            if len(parts) == 4 and parts[:3] == ["v1", "admin", "users"]:
                self.require_superadmin()
                try:
                    uid = int(parts[3])
                except ValueError:
                    raise ApiError(400, "无效的用户 ID", "INVALID_ID")
                if self.command in ("PATCH", "PUT"):
                    data = self.read_json(8192)
                    return self.respond_json(200, {"user": store.admin_update_user(uid, data)})
                if self.command == "DELETE":
                    return self.respond_json(200, store.admin_delete_user(uid))

            if self.command == "DELETE" and len(parts) == 5 and parts[:3] == ["v1", "admin", "users"] and parts[4] == "cloud-data":
                self.require_superadmin()
                try:
                    uid = int(parts[3])
                except ValueError:
                    raise ApiError(400, "无效的用户 ID", "INVALID_ID")
                return self.respond_json(200, {"user": store.admin_clear_user_cloud_data(uid)})

            raise ApiError(404, "接口不存在", "NOT_FOUND")
        except ApiError as exc:
            payload = {"error": exc.message, "code": exc.code, **exc.extra}
            self.respond_json(exc.status, payload)
        except Exception:
            logging.exception("Unhandled error while handling %s %s", self.command, self.path)
            self.respond_json(500, {"error": "服务器内部错误", "code": "INTERNAL_ERROR"})

    do_GET = handle_request
    do_HEAD = handle_request
    do_POST = handle_request
    do_PUT = handle_request
    do_PATCH = handle_request
    do_DELETE = handle_request
    do_OPTIONS = handle_request


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="shiguang_cloud", description="Shiguang account & cloud backup server")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_serve = sub.add_parser("serve", help="Run HTTP server")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=9445)
    p_serve.add_argument("--data", default="/var/lib/shiguang-cloud")

    p_seed = sub.add_parser("seed-superadmin", help="Create or update superadmin account")
    p_seed.add_argument("--data", default="/var/lib/shiguang-cloud")
    p_seed.add_argument("--username", required=True)
    p_seed.add_argument("--password", default="")
    p_seed.add_argument("--password-env", default="")
    p_seed.add_argument("--nickname", default="超级管理员")

    p_list = sub.add_parser("list-users", help="List accounts")
    p_list.add_argument("--data", default="/var/lib/shiguang-cloud")

    args = parser.parse_args(argv)
    secret = os.environ.get("SHIGUANG_CLOUD_SECRET", "")
    if not secret and args.cmd != "serve":
        secret = "cli-bootstrap-placeholder-secret-0000"
    store = CloudStore(args.data, secret)

    if args.cmd == "seed-superadmin":
        pw = args.password or (os.environ.get(args.password_env, "") if args.password_env else "")
        if not pw:
            pw = sys.stdin.readline().rstrip("\r\n")
        user = store.seed_superadmin(args.username, pw, args.nickname)
        print(json.dumps({"seeded": True, "username": user["username"], "role": user["role"], "cloud_enabled": user["cloud_enabled"]}, ensure_ascii=False))
        return

    if args.cmd == "list-users":
        print(json.dumps(store.admin_list_users(), ensure_ascii=False, indent=2))
        return

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    server = CloudHTTPServer((args.host, args.port), CloudHandler, store)
    logging.info("ShiguangCloud v%s listening on http://%s:%d (data=%s)", __version__, args.host, args.port, args.data)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
