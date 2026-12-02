"""Automated integration tests for Shiguang Cloud account & 1 GB storage server."""

from __future__ import annotations

import hashlib
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

SERVER_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVER_ROOT))

from shiguang_cloud import DEFAULT_QUOTA_BYTES  # noqa: E402
from shiguang_cloud.server import CloudHandler, CloudHTTPServer, CloudStore  # noqa: E402


class CloudServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = CloudStore(self.tmp.name, "test-signing-secret-must-be-long-enough-123456")
        self.store.seed_superadmin("admin_root", "RootPass@2026", "超级管理员")
        self.httpd = CloudHTTPServer(("127.0.0.1", 0), CloudHandler, self.store)
        self.port = self.httpd.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=3)
        self.tmp.cleanup()

    def req(self, method: str, path: str, body=None, token: str | None = None, content_type: str = "application/json"):
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        raw = None
        if body is not None:
            if isinstance(body, (bytes, bytearray)):
                raw = bytes(body)
                headers["Content-Type"] = content_type
            else:
                raw = json.dumps(body).encode("utf-8")
                headers["Content-Type"] = "application/json"
        r = Request(self.base + path, data=raw, headers=headers, method=method)
        try:
            with urlopen(r, timeout=10) as resp:
                data = resp.read()
                if resp.headers.get("Content-Type", "").startswith("application/json"):
                    return resp.status, json.loads(data.decode("utf-8"))
                return resp.status, data
        except HTTPError as err:
            try:
                data = err.read()
            finally:
                err.close()
            try:
                return err.code, json.loads(data.decode("utf-8"))
            except Exception:
                return err.code, data

    def test_health(self):
        status, body = self.req("GET", "/v1/health")
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["default_quota_bytes"], DEFAULT_QUOTA_BYTES)

    def test_web_admin_console_served(self):
        status, body = self.req("GET", "/")
        self.assertEqual(status, 200)
        html = body.decode("utf-8")
        self.assertIn("拾光 · 云端账号管理控制台", html)
        self.assertIn("/v1/admin/users", html)
        self.assertNotIn('max="1024"', html)

    def test_full_account_permission_cloud_quota_and_gc_flow(self):
        # 1. Superadmin login
        st, admin_login = self.req("POST", "/v1/auth/login", {"username": "admin_root", "password": "RootPass@2026"})
        self.assertEqual(st, 200)
        admin_token = admin_login["access_token"]
        self.assertEqual(admin_login["user"]["role"], "superadmin")
        self.assertTrue(admin_login["user"]["cloud_enabled"])
        self.assertEqual(admin_login["user"]["quota_bytes"], 1024 * 1024 * 1024)

        # 2. Normal user self-registration (cloud_enabled defaults to False)
        st, alice_reg = self.req("POST", "/v1/auth/register", {"username": "alice", "password": "AlicePassword1", "nickname": "爱丽丝"})
        self.assertEqual(st, 201)
        alice_token = alice_reg["access_token"]
        alice_id = alice_reg["user"]["id"]
        self.assertFalse(alice_reg["user"]["cloud_enabled"])
        self.assertEqual(alice_reg["user"]["role"], "user")

        # 3. Non-cloud user cannot access cloud blobs or snapshots
        photo_bytes = b"\xff\xd8\xff\xe0" + b"A" * 8192
        photo_sha = hashlib.sha256(photo_bytes).hexdigest()
        st, err = self.req("PUT", f"/v1/cloud/blobs/{photo_sha}", photo_bytes, token=alice_token, content_type="image/jpeg")
        self.assertEqual(st, 403)
        self.assertEqual(err["code"], "CLOUD_DISABLED")

        # 4. Non-admin cannot access admin endpoints
        st, _ = self.req("GET", "/v1/admin/users", token=alice_token)
        self.assertEqual(st, 403)

        # 5. Superadmin enables cloud for Alice
        st, patched = self.req("PATCH", f"/v1/admin/users/{alice_id}", {"cloud_enabled": True}, token=admin_token)
        self.assertEqual(st, 200)
        self.assertTrue(patched["user"]["cloud_enabled"])

        # 6. Alice checks blobs, uploads once, dedups on second upload
        st, chk = self.req("POST", "/v1/cloud/blobs/check", {"hashes": [photo_sha]}, token=alice_token)
        self.assertEqual(st, 200)
        self.assertEqual(chk["missing"], [photo_sha])

        st, up1 = self.req("PUT", f"/v1/cloud/blobs/{photo_sha}", photo_bytes, token=alice_token, content_type="image/jpeg")
        self.assertEqual(st, 200)
        self.assertFalse(up1["deduplicated"])
        self.assertEqual(up1["used_bytes"], len(photo_bytes))

        st, up2 = self.req("PUT", f"/v1/cloud/blobs/{photo_sha}", photo_bytes, token=alice_token, content_type="image/jpeg")
        self.assertEqual(st, 200)
        self.assertTrue(up2["deduplicated"])
        self.assertEqual(up2["used_bytes"], len(photo_bytes))

        # 7. Cross-user isolation: admin cannot read Alice's blob directly
        st, _ = self.req("GET", f"/v1/cloud/blobs/{photo_sha}", token=admin_token)
        self.assertEqual(st, 404)

        # 8. Alice commits snapshot and downloads it back
        st, snap = self.req(
            "POST",
            "/v1/cloud/snapshots",
            {
                "note": "首次云端备份",
                "device": "Android",
                "app_version": "2.4.0",
                "records": [
                    {
                        "id": "r-1",
                        "date": "2026-11-29",
                        "text": "今天天气很好",
                        "photos": [f"blob:{photo_sha}"],
                        "mood": "calm",
                        "weather": "sun",
                        "location": "苏州",
                        "tags": ["日常"],
                        "starred": True,
                        "createdAt": 1700000000000,
                    }
                ],
                "settings": {"nickname": "爱丽丝"},
            },
            token=alice_token,
        )
        self.assertEqual(st, 201)
        snap_id = snap["snapshot"]["id"]
        self.assertGreater(snap["used_bytes"], len(photo_bytes))

        st, loaded = self.req("GET", f"/v1/cloud/snapshots/{snap_id}", token=alice_token)
        self.assertEqual(st, 200)
        self.assertEqual(loaded["payload"]["records"][0]["text"], "今天天气很好")

        st, raw_blob = self.req("GET", f"/v1/cloud/blobs/{photo_sha}", token=alice_token)
        self.assertEqual(st, 200)
        self.assertEqual(raw_blob, photo_bytes)

        # 9. Quota enforcement (set 1 MB quota to test exact overflow cleanly)
        st, _ = self.req("PATCH", f"/v1/admin/users/{alice_id}", {"quota_bytes": 1024 * 1024}, token=admin_token)
        self.assertEqual(st, 200)
        oversized = b"X" * (1024 * 1024)
        oversized_sha = hashlib.sha256(oversized).hexdigest()
        st, qerr = self.req("PUT", f"/v1/cloud/blobs/{oversized_sha}", oversized, token=alice_token)
        self.assertEqual(st, 413)
        self.assertEqual(qerr["code"], "QUOTA_EXCEEDED")
        self.assertIn("1.0 MB", qerr["error"])

        # Allow quotas > 1 GB (1 GB cap removed)
        ten_gb = 10 * 1024 * 1024 * 1024
        st, expanded = self.req("PATCH", f"/v1/admin/users/{alice_id}", {"quota_bytes": ten_gb}, token=admin_token)
        self.assertEqual(st, 200)
        self.assertEqual(expanded["user"]["quota_bytes"], ten_gb)
        self.assertFalse(expanded["user"]["unlimited_quota"])

        # Allow unlimited quota (0) and verify blob upload succeeds
        st, unlim = self.req("PATCH", f"/v1/admin/users/{alice_id}", {"quota_bytes": 0}, token=admin_token)
        self.assertEqual(st, 200)
        self.assertEqual(unlim["user"]["quota_bytes"], 0)
        self.assertTrue(unlim["user"]["unlimited_quota"])
        st, up_unlim = self.req("PUT", f"/v1/cloud/blobs/{oversized_sha}", oversized, token=alice_token)
        self.assertEqual(st, 200)
        self.assertEqual(up_unlim["quota_bytes"], 0)

        # Reject invalid negative or sub-1MB non-zero quotas
        st, _ = self.req("PATCH", f"/v1/admin/users/{alice_id}", {"quota_bytes": -1}, token=admin_token)
        self.assertEqual(st, 400)
        st, _ = self.req("PATCH", f"/v1/admin/users/{alice_id}", {"quota_bytes": 512 * 1024}, token=admin_token)
        self.assertEqual(st, 400)

        # Admin can create a user directly with >1 GB quota
        st, bob = self.req(
            "POST",
            "/v1/admin/users",
            {
                "username": "bob_large",
                "password": "BobPassword1",
                "nickname": "鲍勃",
                "cloud_enabled": True,
                "quota_bytes": 20 * 1024 * 1024 * 1024,
            },
            token=admin_token,
        )
        self.assertEqual(st, 201)
        self.assertEqual(bob["user"]["quota_bytes"], 20 * 1024 * 1024 * 1024)

        # 10. Deleting snapshot immediately GCs orphaned blobs & reclaims 100% quota
        st, deleted = self.req("DELETE", f"/v1/cloud/snapshots/{snap_id}", token=alice_token)
        self.assertEqual(st, 200)
        self.assertEqual(deleted["removed_blobs"], 2)
        self.assertEqual(deleted["used_bytes"], 0)

        # 11. Superadmin protection: cannot disable or delete superadmin
        admin_id = admin_login["user"]["id"]
        st, _ = self.req("PATCH", f"/v1/admin/users/{admin_id}", {"cloud_enabled": False}, token=admin_token)
        self.assertEqual(st, 400)
        st, _ = self.req("DELETE", f"/v1/admin/users/{admin_id}", token=admin_token)
        self.assertEqual(st, 400)

        # 12. Change password invalidates old token
        st, chg = self.req(
            "POST",
            "/v1/auth/change-password",
            {"old_password": "AlicePassword1", "new_password": "AlicePassword2"},
            token=alice_token,
        )
        self.assertEqual(st, 200)
        st, _ = self.req("GET", "/v1/auth/me", token=alice_token)
        self.assertEqual(st, 401)
        st, me = self.req("GET", "/v1/auth/me", token=chg["access_token"])
        self.assertEqual(st, 200)
        self.assertEqual(me["user"]["username"], "alice")


if __name__ == "__main__":
    unittest.main()
