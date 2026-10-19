"""
WATTS Time Study Trainer — Flask entry point for Posit Connect.

The trainer is a static, client-side web app (everything lives in ``static/``). This module only
serves those files so the app can be published to Posit Connect as a Python/Flask application
(``rsconnect deploy flask`` or git-backed publishing with ``manifest.json``), or run locally with
``python app.py``.

All URLs used by the front end are relative, so the app works under the sub-path Posit Connect
assigns (for example ``/content/<guid>/``).
"""
import mimetypes
import os

from flask import Flask, send_from_directory

# Windows can map .js to text/plain via the registry, which makes browsers refuse ES modules.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

app = Flask(__name__, static_folder=None)


@app.route("/")
def index():
    response = send_from_directory(STATIC_DIR, "index.html")
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.route("/healthz")
def healthz():
    return {"status": "ok"}


@app.route("/<path:filename>")
def static_files(filename):
    response = send_from_directory(STATIC_DIR, filename)
    # Vendored libraries never change between releases; app code may.
    if filename.startswith("vendor/"):
        response.headers["Cache-Control"] = "public, max-age=604800"
    else:
        response.headers["Cache-Control"] = "no-cache"
    return response


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5050"))
    print(f"WATTS Time Study Trainer: http://localhost:{port}/")
    app.run(host="0.0.0.0", port=port, debug=False)
