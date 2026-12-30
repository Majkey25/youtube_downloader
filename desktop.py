"""Start the installed downloader on a private, OS-assigned loopback port."""

import logging
import os
import sys
import webbrowser
from pathlib import Path

from werkzeug.serving import make_server


def main() -> None:
    root = Path(__file__).resolve().parent
    os.chdir(root)
    tools = Path(sys.executable).parent
    if os.name == "nt":
        tools /= "Scripts"
        ffmpeg = root / "ffmpeg-9.1-essentials_build" / "bin"
        os.environ["PATH"] = str(ffmpeg) + os.pathsep + os.environ["PATH"]
    os.environ["PATH"] = str(tools) + os.pathsep + os.environ["PATH"]
    os.environ["PYTHONNOUSERSITE"] = "1"
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    os.environ.pop("PYTHONPATH", None)
    os.environ.pop("PYTHONHOME", None)
    os.environ["TRUST_PROXY_HEADERS"] = "0"
    os.environ["TRUST_X_REAL_IP"] = "0"
    data = Path.home() / ".download-media"
    data.mkdir(mode=0o700, exist_ok=True)
    os.environ["DOWNLOAD_DIR"] = str(data)

    import app

    logging.getLogger("werkzeug").setLevel(logging.WARNING)
    app.app.config["TRUSTED_HOSTS"] = ["127.0.0.1"]
    with make_server("127.0.0.1", 0, app.app, threaded=True) as server:
        address = f"http://127.0.0.1:{server.server_port}"
        app.ALLOWED_ORIGINS = frozenset({address})
        print(f"Download Media   {address}", flush=True)
        print("Keep this window open until the file is saved. Press Ctrl+C to quit.")
        if "--no-browser" not in sys.argv:
            webbrowser.open(address)
        server.serve_forever()


if __name__ == "__main__":
    main()
