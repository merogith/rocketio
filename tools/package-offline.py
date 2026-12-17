"""Package an existing production build. Uses only Python's standard library."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
dist = root / "dist"
archive = root / "RocketIO-offline.zip"
if not (dist / "sw.js").is_file():
    raise SystemExit("Run npm run build first.")
with ZipFile(archive, "w", compression=ZIP_DEFLATED) as out:
    for file in sorted(dist.rglob("*")):
        if file.is_file():
            out.write(file, "game/" + file.relative_to(dist).as_posix())
    out.write(root / "tools/play.py", "play.py")
    out.write(root / "LICENSE", "LICENSE")
    out.writestr("START.txt", """RocketIO desktop playtest

Extract the entire zip. With Python 3.9 or later installed, run python3 play.py
from this folder (on Windows, py -3 play.py). The launcher opens the game in
your browser. If the tab does not open, visit http://127.0.0.1:4178/ while
the launcher is running. Keep the launcher open until you finish.
Press Ctrl+C in the terminal to stop it.

Use a keyboard and mouse at 1280 x 720 or larger. Start with the guided demo.
No internet connection or account is required. Saves belong to this browser
profile and address. They are separate from saves on a hosted site.
This test build includes solo play against bots. For a new build, close
all game tabs after the update is ready and reopen the same address.
""")
print(archive)
