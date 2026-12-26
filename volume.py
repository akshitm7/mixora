"""The playing app's own volume, as in the Windows volume mixer. Windows' media controls don't include it."""
from concurrent.futures import ThreadPoolExecutor

# Audio objects belong to the thread that made them, so every call goes through one thread.
_worker = ThreadPoolExecutor(max_workers=1)


def _plain(text):
    return ''.join(c for c in text.lower() if c.isalnum())


def belongs(process, app_id):
    """Is the program `process` (Spotify.exe) the app Windows calls `app_id`?"""
    name = _plain(process.lower().removesuffix('.exe'))
    return len(name) >= 5 and name in _plain(app_id)


def _outputs(app_id):
    from pycaw.pycaw import AudioUtilities
    found = []
    for s in AudioUtilities.GetAllSessions():
        try:
            if s.Process and belongs(s.Process.name(), app_id):
                found.append(s.SimpleAudioVolume)
        except Exception:  # a program that closed while we were looking
            continue
    return found


def _read(app_id):
    outputs = _outputs(app_id)
    if not outputs:
        return None
    return {'level': round(outputs[0].GetMasterVolume(), 3), 'muted': bool(outputs[0].GetMute())}


def _write(app_id, level, muted):
    outputs = _outputs(app_id)
    for out in outputs:
        if level is not None:
            out.SetMasterVolume(max(0.0, min(float(level), 1.0)), None)
        if muted is not None:
            out.SetMute(bool(muted), None)
    return bool(outputs)


def _run(fn, *args):
    try:
        return _worker.submit(fn, *args).result(timeout=5)
    except Exception as e:  # no sound device, or Windows refused
        print(f'Mixora: volume failed: {e!r}', flush=True)
        return None


def read(app_id):
    return _run(_read, app_id) if app_id else None


def write(app_id, level=None, muted=None):
    return bool(app_id and _run(_write, app_id, level, muted))
