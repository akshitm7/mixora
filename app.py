"""Mixora Anywhere (test): a record that follows whatever music app is playing on this PC."""
import os
import sys
import time
from urllib.parse import quote

import requests
from flask import Flask, abort, jsonify, render_template, request

import media
import volume

# Inside the packaged .exe the pages are unpacked to a temporary folder.
HERE = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
app = Flask(__name__, template_folder=os.path.join(HERE, 'templates'), static_folder=os.path.join(HERE, 'static'))
PORT = int(os.environ.get('MIXORA_PORT', 8890))


@app.before_request
def only_this_computer():
    # Another website must not be able to read or control what is playing here.
    if request.host.split(':')[0] not in ('127.0.0.1', 'localhost'):
        abort(403)
    if request.method == 'POST' and request.headers.get('X-Mixora') != '1':
        abort(403)


@app.get('/')
def home():
    return render_template('home.html')


@app.get('/player')
def player():
    return render_template('index.html')


@app.get('/island')
def island():
    return render_template('island.html')


@app.get('/api/now')
def now():
    return jsonify(media.read(request.args.get('app')))


@app.get('/api/art')
def art():
    found = media.artwork(request.args.get('app'))
    if not found:
        abort(404)
    data, kind = found
    return app.response_class(data, mimetype=kind, headers={'Cache-Control': 'no-store'})


# Only these can be opened: (the desktop app's link, the website if it isn't installed).
PLAYERS = {
    'spotify': ('spotify:', 'https://open.spotify.com'),
}


def installed(link):
    """True when an app on this computer has registered for this kind of link."""
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, link.rstrip(':')) as key:
            winreg.QueryValueEx(key, 'URL Protocol')
        return True
    except OSError:
        return False


@app.post('/api/open')
def open_player():
    choice = PLAYERS.get((request.get_json(silent=True) or {}).get('player'))
    if not choice:
        return jsonify(ok=False), 400
    link, website = choice
    target = link if installed(link) else website
    try:
        os.startfile(target)
    except OSError:
        return jsonify(ok=False), 500
    return jsonify(ok=True, where='app' if target == link else 'website')


@app.post('/api/find')
def find_song():
    """Open Spotify's search for a past song. Windows can't ask an app to play a particular one."""
    body = request.get_json(silent=True) or {}
    title, artist = body.get('title'), body.get('artist')
    if not isinstance(title, str) or not isinstance(artist, str) or not title.strip():
        return jsonify(ok=False), 400
    words = quote(f'{title[:120]} {artist[:80]}'.strip(), safe='')
    link, website = PLAYERS['spotify']
    target = f'{link}search:{words}' if installed(link) else f'{website}/search/{words}'
    try:
        os.startfile(target)
    except OSError:
        return jsonify(ok=False), 500
    return jsonify(ok=True, where='app' if target.startswith(link) else 'website')


@app.post('/api/command')
def command():
    body = request.get_json(silent=True) or {}
    action, seconds = body.get('action'), body.get('seconds')
    if action == 'seek' and not isinstance(seconds, (int, float)):
        return jsonify(ok=False), 400
    if action in ('shuffle', 'repeat') and not isinstance(seconds, int):
        return jsonify(ok=False), 400
    return jsonify(ok=bool(media.command(action, body.get('app'), seconds)))


@app.get('/api/volume')
def get_volume():
    return jsonify(volume=volume.read(request.args.get('app')))


@app.post('/api/volume')
def set_volume():
    body = request.get_json(silent=True) or {}
    level, muted = body.get('level'), body.get('muted')
    if level is not None and not isinstance(level, (int, float)):
        return jsonify(ok=False), 400
    return jsonify(ok=volume.write(body.get('app'), level, muted))


# ─── Lyrics (LRCLIB: free, no key) ─────────────────────────────

LRCLIB = 'https://lrclib.net/api'
_lyrics_cache = {}


def ask_lyrics(path, params):
    """One LRCLIB request, tried twice: it is free and sometimes slow or briefly down."""
    for last_try in (False, True):
        try:
            r = requests.get(f'{LRCLIB}/{path}', params=params, headers={'User-Agent': 'Mixora/1.0'}, timeout=10)
            if r.status_code < 500 and r.status_code != 429:
                return r.json() if r.status_code == 200 else None
            r.raise_for_status()
        except (requests.RequestException, ValueError) as e:
            if last_try:
                print(f'Mixora: lyrics {path} failed: {e}', flush=True)
                raise
        time.sleep(1)


def fetch_lyrics(name, artist, album, duration_s):
    hit, failed = None, False
    try:
        hit = ask_lyrics('get', {'track_name': name, 'artist_name': artist, 'album_name': album, 'duration': duration_s})
    except (requests.RequestException, ValueError):
        failed = True  # the search below may still work
    if not (hit and (hit.get('syncedLyrics') or hit.get('instrumental'))):
        try:
            rows = ask_lyrics('search', {'track_name': name, 'artist_name': artist}) or []
        except (requests.RequestException, ValueError):
            if not hit:
                raise
            rows = []
        # Accept a synced version only if its length matches, or timings would drift.
        match = next((r for r in rows if r.get('syncedLyrics') and abs((r.get('duration') or 0) - duration_s) <= 3), None)
        hit = match or hit or next((r for r in rows if r.get('plainLyrics')), None)
        if failed and not hit:
            raise requests.ConnectionError('lyrics lookup incomplete')  # don't remember "none" for this song
    hit = hit or {}
    return {
        'synced': hit.get('syncedLyrics') or '',
        'plain': hit.get('plainLyrics') or '',
        'instrumental': bool(hit.get('instrumental')),
    }


@app.get('/api/lyrics')
def lyrics():
    name, artist = request.args.get('name', ''), request.args.get('artist', '')
    album = request.args.get('album', '')
    duration_s = round(request.args.get('duration', 0, type=int) / 1000)
    if not name or not artist:
        return jsonify(synced='', plain='', instrumental=False)
    key = (name, artist, album, duration_s)
    if key not in _lyrics_cache:
        try:
            found = fetch_lyrics(name, artist, album, duration_s)
        except (requests.RequestException, ValueError):
            return jsonify(error='lyrics', message="Couldn't reach the lyrics service"), 502
        if len(_lyrics_cache) >= 200:
            _lyrics_cache.pop(next(iter(_lyrics_cache)))
        _lyrics_cache[key] = found
    return jsonify(_lyrics_cache[key])


if __name__ == '__main__':
    print(f'Mixora Anywhere: http://127.0.0.1:{PORT}')
    app.run(host='127.0.0.1', port=PORT)
