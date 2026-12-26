/* Mixora — lyrics that follow playback. Line timings come from LRCLIB. */
(() => {
    'use strict';
    const box = document.getElementById('lyrics-scroll');
    let lines = [];        // { at: ms, node }
    let active = -2;
    let songId = null;
    let generation = 0;
    let userUntil = 0;     // don't fight the user's own scrolling
    let seek = () => {};

    function message(text) {
        lines = [];
        active = -2;
        box.textContent = '';
        const p = document.createElement('p');
        p.className = 'lyrics-msg';
        p.textContent = text;
        box.appendChild(p);
        box.scrollTop = 0;
    }

    function parse(lrc) {
        const out = [];
        lrc.split('\n').forEach((row) => {
            const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
            const text = row.replace(/\[[^\]]*\]/g, '').trim();
            stamps.forEach((m) => out.push({ at: (Number(m[1]) * 60 + Number(m[2])) * 1000, text }));
        });
        out.sort((a, b) => a.at - b.at);
        if (out.length && out[0].at > 5000) out.unshift({ at: 0, text: '' });
        return out;
    }

    function addLine(text) {
        const p = document.createElement('p');
        const span = document.createElement('span');
        p.className = text ? 'ln' : 'ln gap';
        span.textContent = text || '• • •';
        p.appendChild(span);
        box.appendChild(p);
        return p;
    }

    function show(data) {
        if (data.instrumental) return message('Instrumental. Nothing to sing along to.');
        const synced = parse(data.synced || '');
        lines = [];
        active = -2;
        box.textContent = '';
        box.scrollTop = 0;
        if (synced.length) {
            lines = synced.map((l) => {
                const node = addLine(l.text);
                node.addEventListener('click', () => { userUntil = 0; seek(l.at); });
                return { at: l.at, node };
            });
        } else if (data.plain) {
            const note = document.createElement('p');
            note.className = 'lyrics-note';
            note.textContent = 'These lyrics have no timing, so scroll at your own pace.';
            box.appendChild(note);
            data.plain.split('\n').forEach((t) => addLine(t.trim()).classList.add('plain'));
        } else {
            message('No lyrics found for this song.');
        }
    }

    let current = null;    // the song we want lyrics for
    let retryTimer = null;

    async function load(track) {
        const id = track ? track.id : null;
        current = track;
        if (id === songId) return;
        songId = id;
        clearTimeout(retryTimer);
        const gen = ++generation;
        if (!track) return message('Lyrics show up here when a song plays.');
        if (track.is_episode) return message('No lyrics for podcasts.');
        message('Finding lyrics…');
        fetchFor(track, gen, 0);
    }

    async function fetchFor(track, gen, attempt) {
        const q = new URLSearchParams({
            name: track.name, artist: track.artist || track.artists,
            album: track.album || '', duration: track.duration_ms,
        });
        try {
            const res = await fetch('/api/lyrics?' + q, { credentials: 'same-origin' });
            const data = await res.json();
            if (gen !== generation) return;
            if (res.ok) return show(data);
            if (res.status === 401) return;
        } catch (_) {
            if (gen !== generation) return;
        }
        // Try again by itself twice, then leave a button.
        if (attempt < 2) {
            message("The lyrics service didn't answer. Trying again…");
            retryTimer = setTimeout(() => fetchFor(track, gen, attempt + 1), attempt ? 8000 : 3000);
            return;
        }
        message("Couldn't reach the lyrics service.");
        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'btn-ghost';
        again.textContent = 'Try again';
        again.addEventListener('click', () => { songId = null; load(current); });
        box.appendChild(again);
    }

    function centre(node) {
        if (!node || !box.clientHeight) return;
        const reduced = document.body.dataset.motion === 'reduced';
        // Short boxes (Ambient) centre the line; tall ones keep it just above the middle.
        const anchor = document.body.dataset.mode === 'ambient' ? 0 // current line on top, the next one under it
            : box.clientHeight < 200 ? (box.clientHeight - node.offsetHeight) / 2 : box.clientHeight * 0.4 - node.offsetHeight / 2;
        box.scrollTo({ top: node.offsetTop - anchor, behavior: reduced ? 'auto' : 'smooth' });
    }

    function tick(ms) {
        if (!lines.length) return;
        const t = ms + (window.MixoraPrefs ? window.MixoraPrefs.get().offset : 0);
        let i = -1;
        while (i + 1 < lines.length && lines[i + 1].at <= t) i++;
        if (i !== active) {
            active = i;
            lines.forEach((l, n) => {
                const d = Math.abs(n - Math.max(i, 0));
                l.node.classList.toggle('active', n === i);
                l.node.classList.toggle('past', n < i);
                l.node.dataset.d = Math.min(d, 4);
            });
            if (Date.now() > userUntil) centre(lines[Math.max(i, 0)].node);
        }
        if (i >= 0) {
            // Line-level timing only: the sweep across a line is an estimate.
            const next = lines[i + 1] ? lines[i + 1].at : lines[i].at + 4000;
            const span = Math.min(next - lines[i].at, 7000) * 0.9;
            const pct = Math.max(0, Math.min(1, (t - lines[i].at) / span)) * 100;
            lines[i].node.style.setProperty('--p', pct.toFixed(1) + '%');
        }
    }

    function recentre() { userUntil = 0; active = -2; }

    ['wheel', 'touchmove', 'pointerdown'].forEach((type) =>
        box.addEventListener(type, (e) => {
            if (type === 'pointerdown' && e.target.closest('.ln')) return;
            userUntil = Date.now() + 4000;
        }, { passive: true }));
    window.addEventListener('resize', recentre);

    window.MixoraLyrics = { load, tick, recentre, onSeek: (fn) => { seek = fn; } };
    load(null);
})();
