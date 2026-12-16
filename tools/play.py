"""Start the bundled RocketIO playtest on this computer using Python 3."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

if __name__ == "__main__":
    folder = Path(__file__).resolve().parent / "game"
    if not (folder / "index.html").is_file():
        raise SystemExit("Extract the entire RocketIO zip before starting play.py.")
    handler = partial(SimpleHTTPRequestHandler, directory=str(folder))
    try:
        # Keep the origin stable across launches so progress stays accessible.
        server = ThreadingHTTPServer(("127.0.0.1", 4178), handler)
    except OSError as error:
        raise SystemExit(f"Cannot start RocketIO on port 4178. Close any previous launcher and retry. {error}")
    with server:
        url = "http://127.0.0.1:4178/"
        print(f"Open {url} to play. Press Ctrl+C here to stop.")
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
