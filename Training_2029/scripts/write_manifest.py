"""
Regenerate manifest.json for Posit Connect (git-backed publishing or `rsconnect deploy manifest`).

The manifest lists every file Connect should bundle, with an MD5 checksum. Run this after changing
anything under static/, app.py or requirements.txt:

    python scripts/write_manifest.py          # rewrite manifest.json
    python scripts/write_manifest.py --check  # exit 1 if manifest.json is out of date

Only the standard library is used, so it runs anywhere Python 3.8+ is installed.
"""
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOP_LEVEL = ["app.py", "requirements.txt"]
SKIP = {"static/dev.html"}  # developer-only screenshot harness

METADATA = {
    "version": 1,
    "locale": "en_US.UTF-8",
    "metadata": {"appmode": "python-api", "entrypoint": "app:app"},
    "python": {
        "version": "3.11.0",
        "package_manager": {"name": "pip", "package_file": "requirements.txt"},
    },
    "environment": {"python": {"requires": ">=3.9"}},
}


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def deploy_files():
    files = list(TOP_LEVEL)
    for base, dirs, names in os.walk(os.path.join(ROOT, "static")):
        dirs.sort()
        for name in sorted(names):
            rel = os.path.relpath(os.path.join(base, name), ROOT).replace(os.sep, "/")
            # The film builder atomically promotes completed .part files.
            if rel.startswith("static/film/") and name.endswith(".part"):
                continue
            if rel not in SKIP and not name.startswith("."):
                files.append(rel)
    return files


def build():
    manifest = dict(METADATA)
    manifest["files"] = {rel: {"checksum": md5(os.path.join(ROOT, rel))} for rel in deploy_files()}
    return manifest


def main():
    path = os.path.join(ROOT, "manifest.json")
    manifest = build()
    text = json.dumps(manifest, indent=2) + "\n"
    if "--check" in sys.argv:
        current = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
        if current != text:
            print("manifest.json is out of date — run: python scripts/write_manifest.py")
            sys.exit(1)
        print("manifest.json is up to date")
        return
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"Wrote manifest.json ({len(manifest['files'])} files)")


if __name__ == "__main__":
    main()
