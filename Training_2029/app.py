"""
WATTS Time Study Trainer — Flask entry point for Posit Connect.

The trainer is a static, client-side web app (everything lives in ``static/``). This module serves
those files (gzip-compressed, with ETags so repeat visits only revalidate) so the app can be
published to Posit Connect as a Python/Flask application (``rsconnect deploy manifest`` or
git-backed publishing with ``manifest.json``), or run locally with ``python app.py``.

It also keeps the trainer configuration — how each scenario is scored: the WATTS button and lean
type of every element and sub-step, the WATTS catalog and the grading rules — which
administrators edit in the app's Configuration panel:

    GET  api/config                 the published configuration, and who may publish
    PUT  api/config                 publish a new configuration (administrators only)
    GET  api/config/history         previously published versions (newest first)
    GET  api/config/history/<id>    one previous version

Environment variables (Posit Connect: the content's *Vars* panel):

    WATTS_TRAINER_ADMIN_KEY     a shared key that allows publishing (typed into the panel)
    WATTS_TRAINER_ADMINS        comma-separated Posit Connect usernames allowed to publish
    WATTS_TRAINER_ADMIN_GROUPS  comma-separated Posit Connect groups allowed to publish
    WATTS_TRAINER_DATA_DIR      folder for the published configuration and its history. Use a
                                persistent location: the default (``data/`` next to this file) is
                                replaced when the content is redeployed.

With none of the admin variables set, the configuration is read-only (the panel can still preview
changes and download them as JSON to commit as ``static/config/trainer-config.json``).

All URLs used by the front end are relative, so the app works under the sub-path Posit Connect
assigns (for example ``/content/<guid>/``).
"""
import contextlib
import datetime
import gzip
import hashlib
import hmac
import json
import math
import mimetypes
import os
import re
import tempfile
import threading

from flask import Flask, Response, abort, jsonify, request, send_file
from werkzeug.security import safe_join

try:  # POSIX only; Posit Connect runs on Linux. Elsewhere publishing is still serialized per process.
    import fcntl
except ImportError:  # pragma: no cover - Windows
    fcntl = None

# Windows can map .js to text/plain via the registry, which makes browsers refuse ES modules.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")

APP_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(APP_DIR, "static")
REPO_CONFIG = os.path.join(STATIC_DIR, "config", "trainer-config.json")
CONFIG_FILE = "trainer-config.json"
API_ID = "watts-trainer/config"
MAX_CONFIG_BYTES = 512 * 1024
HISTORY_KEEP = 50
LEANS = ("VA", "NVAN", "NVAW", "NVAD")

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 2 * MAX_CONFIG_BYTES


# ── Static files ──────────────────────────────────────────────────────────────────────────────

COMPRESSIBLE = {".js", ".mjs", ".css", ".html", ".svg", ".json", ".txt"}
_files = {}
_files_lock = threading.Lock()


def _load_file(path):
    """File bytes, ETag and gzip body, cached until the file changes."""
    st = os.stat(path)
    stamp = (st.st_mtime_ns, st.st_size)
    with _files_lock:
        hit = _files.get(path)
    if hit and hit["stamp"] == stamp:
        return hit
    with open(path, "rb") as f:
        data = f.read()
    entry = {"stamp": stamp, "data": data, "etag": hashlib.sha256(data).hexdigest()[:20], "gz": None}
    if os.path.splitext(path)[1].lower() in COMPRESSIBLE and len(data) > 1024:
        entry["gz"] = gzip.compress(data, compresslevel=6, mtime=0)
    with _files_lock:
        _files[path] = entry
    return entry


def _etag_matches(header, etag):
    if not header:
        return False
    if header.strip() == "*":
        return True
    return any(tag.strip() in (f'"{etag}"', f'W/"{etag}"') for tag in header.split(","))


def _send_static(filename):
    path = safe_join(STATIC_DIR, filename)
    if path is None or not os.path.isfile(path):
        abort(404)
    # Stream movie ranges directly from disk. Never pin an entire film in each worker.
    if path.lower().endswith(".mp4"):
        return send_file(path, mimetype="video/mp4", conditional=True, etag=True)
    entry = _load_file(path)
    gz = entry["gz"] is not None and "gzip" in request.headers.get("Accept-Encoding", "").lower()
    etag = entry["etag"] + ("-gz" if gz else "")
    # Always revalidate: a redeploy must never mix new app modules with an old cached library.
    headers = {"Cache-Control": "no-cache", "ETag": f'"{etag}"'}
    if entry["gz"] is not None:
        headers["Vary"] = "Accept-Encoding"
    if _etag_matches(request.headers.get("If-None-Match", ""), etag):
        return Response(status=304, headers=headers)
    if gz:
        headers["Content-Encoding"] = "gzip"
    mimetype = mimetypes.guess_type(path)[0] or "application/octet-stream"
    return Response(entry["gz"] if gz else entry["data"], mimetype=mimetype, headers=headers)


@app.route("/")
def index():
    return _send_static("index.html")


@app.route("/healthz")
def healthz():
    return {"status": "ok"}


@app.route("/<path:filename>")
def static_files(filename):
    return _send_static(filename)


# ── Configuration API ─────────────────────────────────────────────────────────────────────────

def _data_dir():
    return os.environ.get("WATTS_TRAINER_DATA_DIR") or os.path.join(APP_DIR, "data")


def _env_set(name):
    return {v.strip().lower() for v in os.environ.get(name, "").split(",") if v.strip()}


def _on_connect():
    return (os.environ.get("RSTUDIO_PRODUCT", "").upper() == "CONNECT"
            or os.environ.get("POSIT_PRODUCT", "").upper() == "CONNECT"
            or bool(os.environ.get("CONNECT_CONTENT_GUID")))


def _connect_viewer():
    """The signed-in Posit Connect viewer, {user, groups}; None outside Connect or when anonymous.

    Connect's proxy sets the RStudio-Connect-Credentials header; it is only trusted when the app
    is actually running on Connect.
    """
    if not _on_connect():
        return None
    raw = request.headers.get("RStudio-Connect-Credentials")
    if not raw:
        return None
    try:
        cred = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(cred, dict) or not cred.get("user"):
        return None
    groups = cred.get("groups") if isinstance(cred.get("groups"), list) else []
    return {"user": str(cred["user"]), "groups": [str(g) for g in groups if g]}


def _auth():
    key = os.environ.get("WATTS_TRAINER_ADMIN_KEY", "")
    admins, groups = _env_set("WATTS_TRAINER_ADMINS"), _env_set("WATTS_TRAINER_ADMIN_GROUPS")
    modes = (["key"] if key else []) + (["posit"] if (admins or groups) and _on_connect() else [])
    viewer = _connect_viewer()
    by_posit = bool(viewer and (viewer["user"].lower() in admins or any(g.lower() in groups for g in viewer["groups"])))
    sent = request.headers.get("X-Admin-Key", "")
    by_key = bool(key and sent and hmac.compare_digest(sent.encode("utf-8"), key.encode("utf-8")))
    return {"modes": modes, "user": viewer["user"] if viewer else None, "admin": by_posit or by_key,
            "by": viewer["user"] if by_posit else ("admin key" if by_key else None), "key_sent": bool(sent)}


def _read_config(path):
    with open(path, "rb") as f:
        raw = f.read()
    cfg = json.loads(raw.decode("utf-8"))
    if not isinstance(cfg, dict):
        raise ValueError("not a JSON object")
    return cfg, raw


def _current():
    """The configuration in force: published on this server, else the repository file, else none."""
    for source, path in (("server", os.path.join(_data_dir(), CONFIG_FILE)), ("repository", REPO_CONFIG)):
        try:
            cfg, raw = _read_config(path)
        except FileNotFoundError:
            continue
        except (OSError, ValueError) as err:
            app.logger.warning("Ignoring unreadable trainer configuration %s: %s", path, err)
            continue
        return {"config": cfg, "source": source, "version": f"{source[0]}-{hashlib.sha256(raw).hexdigest()[:16]}"}
    return {"config": None, "source": "defaults", "version": "defaults"}


def _payload(auth, current, **extra):
    body = {
        "api": API_ID,
        "config": current["config"],
        "source": current["source"],
        "version": current["version"],
        "canPublish": auth["admin"],
        "authModes": auth["modes"],
        "user": auth["user"],
        "persistent": bool(os.environ.get("WATTS_TRAINER_DATA_DIR")),
        "history": True,
    }
    body.update(extra)
    return body


def _no_store(resp, status=200):
    resp = jsonify(resp) if isinstance(resp, dict) else resp
    resp.status_code = status
    resp.headers["Cache-Control"] = "no-store"
    return resp


def _error(status, message, **extra):
    return _no_store({"api": API_ID, "message": message, **extra}, status)


@app.route("/api/config", methods=["GET"])
def get_config():
    return _no_store(_payload(_auth(), _current()))


@contextlib.contextmanager
def _publish_lock(_threads=threading.Lock()):
    """Serialize publishing across threads and (on POSIX) across the app's processes."""
    with _threads:
        os.makedirs(_data_dir(), exist_ok=True)
        with open(os.path.join(_data_dir(), ".publish.lock"), "a+") as fh:
            if fcntl:
                fcntl.flock(fh, fcntl.LOCK_EX)
            try:
                yield
            finally:
                if fcntl:
                    fcntl.flock(fh, fcntl.LOCK_UN)


def _write_atomic(path, data):
    folder = os.path.dirname(path)
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise


HISTORY_ID = re.compile(r"^\d{8}T\d{9}Z-[0-9a-f]{8}$")


def _history_dir():
    return os.path.join(_data_dir(), "history")


def _save_history(raw):
    now = datetime.datetime.now(datetime.timezone.utc)
    hid = now.strftime("%Y%m%dT%H%M%S") + f"{now.microsecond // 1000:03d}Z-" + hashlib.sha256(raw).hexdigest()[:8]
    _write_atomic(os.path.join(_history_dir(), hid + ".json"), raw)
    items = sorted(n for n in os.listdir(_history_dir()) if HISTORY_ID.match(n[:-5]) and n.endswith(".json"))
    for old in items[:-HISTORY_KEEP]:
        with contextlib.suppress(OSError):
            os.unlink(os.path.join(_history_dir(), old))


@app.route("/api/config", methods=["PUT", "POST"])
def put_config():
    auth = _auth()
    if not auth["modes"]:
        return _error(403, "Publishing is turned off on this server. Set WATTS_TRAINER_ADMIN_KEY "
                           "(or WATTS_TRAINER_ADMINS on Posit Connect) to allow administrators to publish.")
    if not auth["admin"]:
        if auth["key_sent"]:
            return _error(403, "That admin key is not correct.")
        if "key" in auth["modes"]:
            return _error(401, "Only trainer administrators can publish. Enter the admin key.")
        return _error(403, "Only trainer administrators can publish. Ask to be added to WATTS_TRAINER_ADMINS.")
    if (request.content_length or 0) > MAX_CONFIG_BYTES:
        return _error(413, "The configuration is too large.")
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not isinstance(body.get("config"), dict):
        return _error(400, "Expected a JSON body: {config, comment, baseVersion}.")
    errors = validate_config(body["config"])
    if errors:
        return _error(400, "The configuration is not valid: " + "; ".join(errors[:5]), errors=errors[:30])
    with _publish_lock():
        current = _current()
        base = body.get("baseVersion")
        if base and base != current["version"]:
            return _no_store(_payload(auth, current, conflict=True, message=(
                "Someone else published a change after you loaded the configuration. Their version is "
                "now loaded; review it, then publish again.")), 409)
        cfg = dict(body["config"])
        meta = {k: v for k, v in (cfg.get("meta") or {}).items() if k in ("comment", "source")}
        comment = str(body.get("comment") or "").strip()[:400]
        meta["comment"] = comment
        if not comment:
            meta.pop("comment")
        meta["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        meta["updatedBy"] = auth["by"]
        cfg["meta"] = meta
        raw = (json.dumps(cfg, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
        if len(raw) > MAX_CONFIG_BYTES:
            return _error(413, "The configuration is too large.")
        try:
            _write_atomic(os.path.join(_data_dir(), CONFIG_FILE), raw)
            _save_history(raw)
        except OSError as err:
            app.logger.error("Could not save the trainer configuration: %s", err)
            return _error(500, "The server could not save the configuration (its settings folder is not "
                               "writable). Set WATTS_TRAINER_DATA_DIR to a writable, persistent folder.")
    app.logger.info("Trainer configuration published by %s", auth["by"])
    return _no_store(_payload(auth, _current()))


@app.route("/api/config/history", methods=["GET"])
def config_history():
    folder = _history_dir()
    names = sorted((n for n in os.listdir(folder) if n.endswith(".json") and HISTORY_ID.match(n[:-5])), reverse=True) \
        if os.path.isdir(folder) else []
    current = _current()
    items = []
    for name in names:
        try:
            cfg, raw = _read_config(os.path.join(folder, name))
        except (OSError, ValueError):
            continue
        meta = cfg.get("meta") if isinstance(cfg.get("meta"), dict) else {}
        items.append({"id": name[:-5], "updatedAt": meta.get("updatedAt"), "updatedBy": meta.get("updatedBy"),
                      "comment": meta.get("comment", ""),
                      "current": current["source"] == "server" and current["version"] == f"s-{hashlib.sha256(raw).hexdigest()[:16]}"})
    return _no_store({"api": API_ID, "items": items})


@app.route("/api/config/history/<hid>", methods=["GET"])
def config_history_item(hid):
    if not HISTORY_ID.match(hid):
        abort(404)
    try:
        cfg, _ = _read_config(os.path.join(_history_dir(), hid + ".json"))
    except (OSError, ValueError):
        abort(404)
    return _no_store({"api": API_ID, "id": hid, "config": cfg})


# ── Validation (mirrors normalizeConfig in static/js/core/config.js) ─────────────────────────────

OVERRIDE_TEXT = ("label", "phase", "detail", "note", "task")
GRADING_NUMBERS = ("boundaryTolerance", "minCoverage", "alignRange")


def _text(v, limit=400):
    return isinstance(v, str) and 0 < len(v) <= limit


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _validate_catalog(cat, errs):
    if not isinstance(cat, list) or not 0 < len(cat) <= 40:
        errs.append("catalog must be a list of 1–40 categories")
        return
    seen = set()
    for i, c in enumerate(cat):
        if not isinstance(c, dict) or not _text(c.get("name")) or not isinstance(c.get("tasks"), list) or len(c["tasks"]) > 60:
            errs.append(f"catalog category {i + 1} needs a name and a list of at most 60 tasks")
            continue
        for t in c["tasks"]:
            if not isinstance(t, dict) or not _text(t.get("name")) or t.get("lean") not in LEANS:
                errs.append(f'catalog "{c["name"]}": every task needs a name and a lean type ({", ".join(LEANS)})')
            elif t["name"] in seen:
                errs.append(f'catalog: task "{t["name"]}" appears more than once')
            else:
                seen.add(t["name"])


def _validate_grading(g, errs):
    if not isinstance(g, dict):
        errs.append("grading must be an object")
        return
    for k, v in g.items():
        if k in ("weights", "credits"):
            if not isinstance(v, dict) or not all(_number(x) for x in v.values()):
                errs.append(f"grading.{k} must hold numbers")
        elif k == "ignoreRepeatTaps":
            if not isinstance(v, bool):
                errs.append("grading.ignoreRepeatTaps must be true or false")
        elif k in GRADING_NUMBERS:
            if not _number(v):
                errs.append(f"grading.{k} must be a number")
        else:
            errs.append(f"grading.{k} is not a grading setting")


def _validate_override(where, o, errs):
    if not isinstance(o, dict):
        errs.append(f"{where} must be an object")
        return
    for k, v in o.items():
        ok = True
        if k in OVERRIDE_TEXT:
            ok = _text(v)
        elif k == "lean":
            ok = v in LEANS
        elif k == "alt":
            ok = isinstance(v, list) and len(v) <= 30 and all(_text(x) for x in v)
        elif k == "altLean":
            ok = isinstance(v, list) and all(x in LEANS for x in v)
        elif k in ("split", "mergeNext"):
            ok = isinstance(v, bool)
        elif k == "subs":
            ok = isinstance(v, dict) and len(v) <= 100 and all(
                re.fullmatch(r"\d{1,3}", str(i)) and isinstance(s, dict)
                and all((sk in ("label", "task") and _text(sv)) or (sk == "lean" and sv in LEANS) for sk, sv in s.items())
                for i, s in v.items())
        else:
            errs.append(f"{where}: {k} is not an element setting")
            continue
        if not ok:
            errs.append(f"{where}: {k} has an invalid value")


def validate_config(cfg):
    """Structural checks; returns a list of problems (empty when the configuration is valid)."""
    errs = []
    if not isinstance(cfg, dict):
        return ["config must be a JSON object"]
    unknown = sorted(set(cfg) - {"schema", "features", "catalog", "grading", "scenarios", "meta"})
    if unknown:
        errs.append("unknown settings: " + ", ".join(unknown))
    if cfg.get("schema", 1) != 1:
        errs.append("schema must be 1")
    features = cfg.get("features", {})
    if not isinstance(features, dict) or not all(isinstance(v, bool) for v in features.values()):
        errs.append("features must hold true/false values")
    if cfg.get("catalog") is not None:
        _validate_catalog(cfg["catalog"], errs)
    if cfg.get("grading") is not None:
        _validate_grading(cfg["grading"], errs)
    scenarios = cfg.get("scenarios", {})
    if not isinstance(scenarios, dict) or len(scenarios) > 50:
        errs.append("scenarios must be an object with at most 50 scenarios")
        scenarios = {}
    for sid, sc in scenarios.items():
        if not isinstance(sc, dict) or set(sc) - {"elements"} or not isinstance(sc.get("elements", {}), dict):
            errs.append(f"scenario {sid} must look like {{elements: {{...}}}}")
            continue
        if len(sc.get("elements", {})) > 300:
            errs.append(f"scenario {sid} has too many element settings")
            continue
        for eid, o in sc.get("elements", {}).items():
            _validate_override(f"{sid} › {eid}", o, errs)
    meta = cfg.get("meta", {})
    if not isinstance(meta, dict) or not all(isinstance(v, str) and len(v) <= 400 for v in meta.values()):
        errs.append("meta must hold short text values")
    return errs


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5050"))
    print(f"WATTS Time Study Trainer: http://localhost:{port}/")
    app.run(host="0.0.0.0", port=port, debug=False)
