"""Start the installed downloader on a private, OS-assigned loopback port."""

import logging
import os
import sys
import webbrowser
from importlib import import_module
from pathlib import Path

from werkzeug.serving import make_server


def bind_windows_workers() -> None:
    # Only the Windows installer includes pywin32. Start the browser first so
    # that closing the server cannot close the user's browser as well.
    jobs = import_module("win32job")
    job = jobs.CreateJobObject(None, "")
    level = jobs.JobObjectExtendedLimitInformation
    limits = jobs.QueryInformationJobObject(job, level)
    limits["BasicLimitInformation"]["LimitFlags"] |= (
        jobs.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    )
    jobs.SetInformationJobObject(job, level, limits)
    jobs.AssignProcessToJobObject(job, import_module("win32api").GetCurrentProcess())
    # Let the OS close the last handle on process exit, including a console close.
    job.Detach()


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
    # A single local client uses the whole hourly allocation on its own machine.
    os.environ.setdefault("RATE_LIMIT_REQUESTS", "60")
    os.environ.setdefault("JOB_MEMORY_BYTES", str(512 * 1024 * 1024))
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
        if os.name == "nt":
            bind_windows_workers()
        server.serve_forever()


if __name__ == "__main__":
    main()
