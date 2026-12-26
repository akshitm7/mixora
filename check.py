"""Try every control on each open player, measure timing, then put it back. Play a song first.
It interrupts each player for about 25 seconds."""
import time

import media


def wait(app, ok, seconds=4):
    end = time.time() + seconds
    while time.time() < end:
        d = media.read(app)
        if d['track'] and d['app'] == app and ok(d):
            return d
        time.sleep(0.2)
    return None


def report(label, ok, note=''):
    print(f"  {'works ' if ok else 'FAILS '} {label} {note}", flush=True)


for player in media.read()['apps']:
    app = player['id']
    start = media.read(app)
    if not start['track']:
        continue
    was_playing, was_at, title = start['playing'], start['position'], start['track']['title']
    others = [a['id'] for a in media.read()['apps'] if a['id'] != app]
    print(f"\n{player['name']} ({'playing' if was_playing else 'paused'} at {was_at:.0f}s of {start['length']:.0f}s)")
    for other in others:
        media.command('pause', other)

    media.command('play', app)
    report('play', wait(app, lambda d: d['playing']) is not None)

    # Timing: each time the app sends a fresh position, how far off was our running estimate?
    last, at, errors, updates = media.read(app), time.time(), [], 0
    end = time.time() + 12
    while time.time() < end:
        time.sleep(0.25)
        d = media.read(app)
        if d['updated'] != last['updated']:
            updates += 1
            if last['playing']:
                errors.append(abs(d['position'] - (last['position'] + time.time() - at)))
            last, at = d, time.time()
    print(f"  timing {updates} position updates in 12s;",
          f"worst drift {max(errors):.2f}s" if errors else 'no update to compare against')

    media.command('pause', app)
    report('pause', wait(app, lambda d: not d['playing']) is not None)

    target = min(was_at + 30, start['length'] - 15)
    media.command('seek', app, target)
    got = wait(app, lambda d: abs(d['raw_position'] - target) < 3)
    report('seek', got is not None, f"(asked {target:.0f}s, got {media.read(app)['raw_position']:.0f}s)")

    media.command('next', app)
    moved = wait(app, lambda d: d['track']['title'] != title, 6)
    report('next', moved is not None)
    if moved:
        time.sleep(1)
        media.command('previous', app)
        back = wait(app, lambda d: d['track']['title'] == title, 6)
        report('previous', back is not None, '' if back else '(the player is on a different song now)')

    media.command('seek', app, was_at)
    time.sleep(0.5)
    media.command('play' if was_playing else 'pause', app)
    end_state = wait(app, lambda d: d['playing'] == was_playing) or media.read(app)
    same = end_state['track']['title'] == title
    print(f"  restored: {'same song' if same else 'DIFFERENT song'}, "
          f"{'playing' if end_state['playing'] else 'paused'} at {end_state['position']:.0f}s")
