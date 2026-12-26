"""Mixora as a desktop app: the local server in the background, shown in its own window."""
import os
import socket
import sys
import threading
import urllib.request

import webview
from werkzeug.serving import make_server

import media
from app import PORT, app
from island import Island

DATA = os.environ.get('MIXORA_DATA') or os.path.join(os.environ.get('LOCALAPPDATA', os.path.expanduser('~')), 'Mixora')


def already_running():
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{PORT}/', timeout=1) as r:
            return b'<title>Mixora</title>' in r.read()
    except OSError:
        return False


def serve():
    """Start the server and return its port. Saved settings belong to the port, so prefer the usual one."""
    if already_running():
        return PORT
    with socket.socket() as s:
        free = s.connect_ex(('127.0.0.1', PORT)) != 0
    server = make_server('127.0.0.1', PORT if free else 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_port


class Bridge:
    """What the page may ask the window to do. A web page can't make this window full screen itself."""

    def __init__(self):
        self._window = None
        self._island = None
        self._full = False

    def island(self, mode):
        if self._island:
            self._island.set_mode(mode)

    def fullscreen(self, on=None):
        want = not self._full if on is None else bool(on)
        if want != self._full:
            self._window.toggle_fullscreen()
            self._full = want
        return self._full


def main():
    if sys.stdout is None:  # a windowed .exe has no console to print to
        os.makedirs(DATA, exist_ok=True)
        sys.stdout = sys.stderr = open(os.path.join(DATA, 'log.txt'), 'a', encoding='utf8', buffering=1)
    port = serve()
    bridge = Bridge()
    bridge._window = webview.create_window('Mixora', f'http://127.0.0.1:{port}/', width=1200, height=760,
                                           min_size=(420, 620), background_color='#D3DEE8', js_api=bridge)
    bridge._island = Island(bridge._window, f'http://127.0.0.1:{port}/island',
                            lambda: bool(media.read().get('track')))
    # private_mode=False keeps the chosen look and the history between launches.
    webview.start(private_mode=False, storage_path=DATA)


if __name__ == '__main__':
    main()
