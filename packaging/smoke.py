"""Check the installed runtime, local HTTP service and origin boundary offline."""

import os
import subprocess
import sys
import tempfile
from http.client import HTTPConnection
from importlib import import_module
from pathlib import Path

root = Path(sys.argv[1]).resolve()
if os.name == "nt":
    python = root / "runtime/python.exe"
    deno = root / "runtime/Scripts/deno.exe"
    bin_dir = root / "ffmpeg-9.1-essentials_build/bin"
else:
    python = root / "runtime/bin/python3.13"
    deno = root / "runtime/bin/deno"
    bin_dir = Path("/usr/bin")

for tool in ("ffmpeg", "ffprobe"):
    exe = bin_dir / (tool + ".exe" if os.name == "nt" else tool)
    subprocess.run([exe, "-version"], check=True, stdout=subprocess.DEVNULL)
subprocess.run([deno, "--version"], check=True)
with tempfile.TemporaryDirectory() as home:
    env = dict(os.environ, HOME=home, USERPROFILE=home)
    with subprocess.Popen(
        [python, "-EsB", "desktop.py", "--no-browser"],
        cwd=root,
        env=env,
        stdout=subprocess.PIPE,
        text=True,
    ) as process:
        try:
            assert process.stdout
            address = process.stdout.readline().strip().split()[-1]
            assert address.startswith("http://127.0.0.1:")
            connection = HTTPConnection(address.removeprefix("http://"), timeout=15)
            connection.request("GET", "/")
            page = connection.getresponse()
            assert page.status == 200 and b"inspectForm" in page.read()
            # The worker rejects this reserved source before any network call.
            for origin, body, expected in [
                ("https://majkey25.github.io", "{}", 403),
                (address, "{}", 400),
                (address, '{"url":"https://open.spotify.com/"}', 422),
            ]:
                connection.request(
                    "POST",
                    "/inspect",
                    body,
                    {"Origin": origin, "Content-Type": "application/json"},
                )
                response = connection.getresponse()
                assert response.status == expected, response.read()
                data = response.read()
                if expected == 422:
                    assert b"Spotify protected tracks" in data
            connection.close()
        finally:
            process.terminate()

if os.name == "nt":
    # A worker in its own console process group must not outlive the launcher.
    launcher_code = """
import desktop, subprocess, sys
desktop.bind_windows_workers()
worker = subprocess.Popen(
    [sys.executable, "-c", "import time; time.sleep(10)"],
    creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
    stdout=subprocess.DEVNULL,
)
print(worker.pid, flush=True)
sys.stdin.readline()
"""
    api = import_module("win32api")
    events = import_module("win32event")
    with subprocess.Popen(
        [python, "-EsB", "-c", launcher_code],
        cwd=root,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as launcher:
        assert launcher.stdin and launcher.stdout
        try:
            worker = api.OpenProcess(0x100000, False, int(launcher.stdout.readline()))
        finally:
            launcher.stdin.close()
        launcher.wait(timeout=5)
        assert events.WaitForSingleObject(worker, 3000) == 0
