"""Tests for the Flask wrapper: static serving and the configuration API.

    python -m unittest discover -s tests/python -v
"""
import gzip
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import app as trainer  # noqa: E402

CONFIG = {
    "schema": 1,
    "features": {"selfGrading": False},
    "catalog": None,
    "grading": {"boundaryTolerance": 5, "weights": {"lean": 60, "elements": 20, "boundaries": 20}},
    "scenarios": {"level-1": {"elements": {"cure-wait": {"task": "Waiting for Parts", "alt": ["Sealant Cure Check"]},
                                           "log-on": {"split": True, "subs": {"2": {"task": "Reading Work Instr"}}}}}},
    "meta": {},
}


class Base(unittest.TestCase):
    env = {}

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="trainer-test-")
        patched = {"WATTS_TRAINER_DATA_DIR": self.tmp, **self.env}
        self.env_patch = mock.patch.dict(os.environ, patched, clear=False)
        self.env_patch.start()
        for k in ("WATTS_TRAINER_ADMIN_KEY", "WATTS_TRAINER_ADMINS", "WATTS_TRAINER_ADMIN_GROUPS", "RSTUDIO_PRODUCT",
                  "POSIT_PRODUCT", "CONNECT_CONTENT_GUID"):
            if k not in patched:
                os.environ.pop(k, None)
        self.client = trainer.app.test_client()

    def tearDown(self):
        self.env_patch.stop()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def put(self, cfg=CONFIG, key=None, headers=None, **body):
        h = dict(headers or {})
        if key:
            h["X-Admin-Key"] = key
        return self.client.put("/api/config", data=json.dumps({"config": cfg, **body}), headers=h, content_type="application/json")


class StaticFiles(Base):
    def test_index_and_modules(self):
        r = self.client.get("/")
        self.assertEqual(r.status_code, 200)
        self.assertIn(b"WATTS", r.data)
        js = self.client.get("/js/main.js")
        self.assertIn("javascript", js.content_type)
        self.assertEqual(js.headers["Cache-Control"], "no-cache")

    def test_gzip_and_etag_revalidation(self):
        r = self.client.get("/vendor/three.min.js", headers={"Accept-Encoding": "gzip, deflate, br"})
        self.assertEqual(r.headers.get("Content-Encoding"), "gzip")
        self.assertEqual(r.headers.get("Vary"), "Accept-Encoding")
        raw = gzip.decompress(r.data)
        self.assertGreater(len(raw), len(r.data) * 2)
        again = self.client.get("/vendor/three.min.js", headers={"Accept-Encoding": "gzip", "If-None-Match": r.headers["ETag"]})
        self.assertEqual(again.status_code, 304)
        self.assertEqual(again.data, b"")
        plain = self.client.get("/vendor/three.min.js")
        self.assertIsNone(plain.headers.get("Content-Encoding"))
        self.assertEqual(plain.data, raw)
        self.assertNotEqual(plain.headers["ETag"], r.headers["ETag"])

    def test_no_path_traversal(self):
        self.assertEqual(self.client.get("/../app.py").status_code, 404)
        self.assertEqual(self.client.get("/%2e%2e/app.py").status_code, 404)
        self.assertEqual(self.client.get("/nope.js").status_code, 404)


class ReadOnly(Base):
    def test_defaults_and_publishing_off(self):
        j = self.client.get("/api/config").get_json()
        self.assertEqual(j["api"], "watts-trainer/config")
        self.assertEqual(j["source"], "defaults")
        self.assertIsNone(j["config"])
        self.assertFalse(j["canPublish"])
        self.assertEqual(j["authModes"], [])
        self.assertTrue(j["persistent"])
        self.assertEqual(self.put().status_code, 403)

    def test_connect_header_ignored_outside_connect(self):
        os.environ["WATTS_TRAINER_ADMINS"] = "jdoe"
        r = self.put(headers={"RStudio-Connect-Credentials": json.dumps({"user": "jdoe", "groups": []})})
        self.assertEqual(r.status_code, 403)


class AdminKey(Base):
    env = {"WATTS_TRAINER_ADMIN_KEY": "s3cret-key"}

    def test_key_required(self):
        self.assertEqual(self.client.get("/api/config").get_json()["authModes"], ["key"])
        self.assertEqual(self.put().status_code, 401)
        self.assertEqual(self.put(key="wrong").status_code, 403)

    def test_publish_history_and_conflict(self):
        version0 = self.client.get("/api/config").get_json()["version"]
        r = self.put(key="s3cret-key", comment="Cure wait is a delay", baseVersion=version0)
        self.assertEqual(r.status_code, 200, r.get_json())
        j = r.get_json()
        self.assertEqual(j["source"], "server")
        self.assertEqual(j["config"]["meta"]["updatedBy"], "admin key")
        self.assertEqual(j["config"]["meta"]["comment"], "Cure wait is a delay")
        self.assertTrue(j["config"]["meta"]["updatedAt"].endswith("Z"))
        self.assertEqual(j["config"]["scenarios"], CONFIG["scenarios"])
        self.assertEqual(self.client.get("/api/config").get_json()["version"], j["version"])
        with open(os.path.join(self.tmp, "trainer-config.json"), encoding="utf-8") as f:
            saved = json.load(f)
        self.assertEqual(saved["grading"]["boundaryTolerance"], 5)

        # A second admin still holding the old version is stopped.
        stale = self.put(key="s3cret-key", baseVersion=version0)
        self.assertEqual(stale.status_code, 409)
        self.assertTrue(stale.get_json()["conflict"])
        self.assertEqual(stale.get_json()["version"], j["version"])

        second = dict(CONFIG, grading={"boundaryTolerance": 3})
        r2 = self.put(second, key="s3cret-key", baseVersion=j["version"])
        self.assertEqual(r2.status_code, 200)

        items = self.client.get("/api/config/history").get_json()["items"]
        self.assertEqual(len(items), 2)
        self.assertTrue(items[0]["current"])
        self.assertFalse(items[1]["current"])
        self.assertEqual(items[1]["comment"], "Cure wait is a delay")
        old = self.client.get(f"/api/config/history/{items[1]['id']}").get_json()
        self.assertEqual(old["config"]["grading"]["boundaryTolerance"], 5)
        self.assertEqual(self.client.get("/api/config/history/..%2Fapp").status_code, 404)
        self.assertEqual(self.client.get("/api/config/history/20260101T000000000Z-deadbeef").status_code, 404)

    def test_invalid_configurations_are_refused(self):
        bad = [
            {"schema": 2},
            {"surprise": 1},
            {"catalog": [{"name": "X", "tasks": [{"name": "T", "lean": "NOPE"}]}]},
            {"catalog": [{"name": "X", "tasks": [{"name": "T", "lean": "VA"}, {"name": "T", "lean": "VA"}]}]},
            {"grading": {"boundaryTolerance": "4"}},
            {"scenarios": {"level-1": {"elements": {"x": {"lean": "BAD"}}}}},
            {"scenarios": {"level-1": {"elements": {"x": {"split": "yes"}}}}},
            {"scenarios": {"level-1": {"elements": {"x": {"subs": {"a": {"label": "q"}}}}}}},
            {"scenarios": {"level-1": {"elements": {"x": {"colour": "red"}}}}},
            {"features": {"selfGrading": "yes"}},
        ]
        for cfg in bad:
            r = self.put(cfg, key="s3cret-key")
            self.assertEqual(r.status_code, 400, cfg)
            self.assertTrue(r.get_json()["errors"], cfg)
        self.assertEqual(self.client.put("/api/config", data="nope", headers={"X-Admin-Key": "s3cret-key"},
                                         content_type="application/json").status_code, 400)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "trainer-config.json")))

    def test_repository_file_is_the_fallback(self):
        repo = os.path.join(self.tmp, "repo-config.json")
        with open(repo, "w", encoding="utf-8") as f:
            json.dump({"schema": 1, "scenarios": {}}, f)
        with mock.patch.object(trainer, "REPO_CONFIG", repo):
            j = self.client.get("/api/config").get_json()
            self.assertEqual(j["source"], "repository")
            self.assertEqual(self.put(key="s3cret-key").status_code, 200)
            self.assertEqual(self.client.get("/api/config").get_json()["source"], "server")


class PositConnect(Base):
    env = {"RSTUDIO_PRODUCT": "CONNECT", "WATTS_TRAINER_ADMINS": "JDoe, other", "WATTS_TRAINER_ADMIN_GROUPS": "ie-leads"}

    def cred(self, user, groups=()):
        return {"RStudio-Connect-Credentials": json.dumps({"user": user, "groups": list(groups)})}

    def test_admin_by_username_or_group(self):
        j = self.client.get("/api/config", headers=self.cred("jdoe")).get_json()
        self.assertTrue(j["canPublish"])
        self.assertEqual(j["user"], "jdoe")
        self.assertEqual(j["authModes"], ["posit"])
        r = self.put(headers=self.cred("jdoe"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["config"]["meta"]["updatedBy"], "jdoe")
        self.assertEqual(self.put(headers=self.cred("someone", ["ie-leads"])).status_code, 200)
        viewer = self.client.get("/api/config", headers=self.cred("trainee")).get_json()
        self.assertFalse(viewer["canPublish"])
        self.assertEqual(self.put(headers=self.cred("trainee")).status_code, 403)
        self.assertEqual(self.put(headers={"RStudio-Connect-Credentials": "not json"}).status_code, 403)


if __name__ == "__main__":
    unittest.main()
