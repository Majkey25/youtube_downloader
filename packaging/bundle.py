"""Stage an isolated, relocatable runtime in a fresh directory for each build."""

import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = Path(sys.argv[1]).resolve()
DEST.mkdir(parents=True)
runtime = DEST / "runtime"
with tempfile.TemporaryDirectory(dir=DEST.parent) as tmp:
    subprocess.run(
        [
            "uv",
            "python",
            "install",
            "3.13.17",
            "--no-bin",
            *(["--no-registry"] if os.name == "nt" else []),
            "--install-dir",
            tmp,
        ],
        check=True,
    )
    (installed,) = Path(tmp).glob("cpython-3.13.17-*")
    installed.rename(runtime)

python = runtime / ("python.exe" if os.name == "nt" else "bin/python3.13")
subprocess.run(
    [
        "uv",
        "pip",
        "install",
        "--python",
        str(python),
        "--prefix",
        str(runtime),
        "--no-cache",
        "-r",
        str(ROOT / "requirements.txt"),
        "deno==2.9.8",
        *(["pywin32==312"] if os.name == "nt" else []),
    ],
    check=True,
)
for name in ("app.py", "config.py", "desktop.py", "LICENSE", "USAGE_POLICY.md"):
    shutil.copy2(ROOT / name, DEST)
for folder in ("templates", "static"):
    shutil.copytree(ROOT / folder, DEST / folder)
if os.name == "nt":
    # ICO supports a PNG payload. Keep the existing 192 px logo unchanged.
    png = (DEST / "static/logo/logo-192x192.png").read_bytes()
    header = struct.pack("<HHHBBBBHHII", 0, 1, 1, 192, 192, 0, 0, 1, 32, len(png), 22)
    (DEST / "download-media.ico").write_bytes(header + png)
