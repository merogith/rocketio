"""Bundle exactly the resources required by the Node room server."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
archive = root / "RocketIO-rooms.zip"
if not (root / "dist/sw.js").is_file() or not (root / "node_modules/ws/package.json").is_file():
    raise SystemExit("Install dependencies and build first.")
with ZipFile(archive, "w", compression=ZIP_DEFLATED) as out:
    for folder in ["dist", "node_modules/ws", "server", "src"]:
        for file in sorted((root / folder).rglob("*")):
            if not file.is_file() or file.is_symlink():
                continue
            if folder in {"src", "server"} and file.suffix != ".js":
                continue
            out.write(file, file.relative_to(root).as_posix())
    out.write(root / "LICENSE", "LICENSE")
    out.write(root / "docs/ROOMS.md", "ROOMS.md")
    out.writestr("package.json", '{"private":true,"type":"module","scripts":{"rooms":"node server/index.js"}}')
    out.writestr("START.txt", """RocketIO private playtest host

Extract the entire archive onto one computer with Node.js 20 or later.
From this folder run node server/index.js. No installation step is needed.
Open http://127.0.0.1:4179/ and choose PRIVATE 1v1.

For a trusted LAN use HOST=0.0.0.0 node server/index.js on macOS or Linux.
On Windows PowerShell, set $env:HOST="0.0.0.0" before running node server/index.js.
Players on the same network open the host computer's LAN address on port 4179.
Keep the server running for the whole match. Press Ctrl+C to stop the server.
Read ROOMS.md for HTTPS, deployment, privacy and reconnect instructions.
""")
print(archive)
