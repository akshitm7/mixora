/* Mixora's island: the current song while the main window is minimised. */
(() => {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const body = document.body;
    const thief = window.ColorThief ? new window.ColorThief() : null;
    const api = () => window.pywebview?.api;
    let state = null, seenAt = 0, song = null, chosen = null, shown = false, timer = null, dragging = false;
    let shrink = null, lines = [], changedAt = 0, notice = null, volume = null;

    /** Second line: a passing notice, else the line being sung, else the artist. */
    function second() {
        const t = state?.track;
        if (!t) return '';
        if (notice && performance.now() < notice.until) return notice.text;
        if (body.classList.contains('large') || performance.now() - changedAt < 4000) return t.artist;
        let offset = 0;
        try { offset = JSON.parse(localStorage.getItem('anywhere.prefs'))?.offset || 0; } catch (_) {}
        const at = position() * 1000 + offset;
        let line = '';
        for (const l of lines) { if (l.at > at) break; line = l.text; }
        return line || t.artist;
    }
    function tellLine() {
        const text = second();
        if ($('artist').textContent !== text) $('artist').textContent = text;
    }

    async function loadLyrics(key) {
        const t = state.track;
        if (!t.artist || state.length < 60 || state.length > 720) return; // probably not a song
        const query = new URLSearchParams({ name: t.title, artist: t.artist, album: t.album || '', duration: Math.round(state.length * 1000) });
        try {
            const data = await (await fetch(`/api/lyrics?${query}`)).json();
            if (song !== key) return;
            lines = (data.synced || '').split('\n').flatMap((row) => {
                const text = row.replace(/\[[^\]]*\]/g, '').trim();
                return [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => ({ at: (Number(m[1]) * 60 + Number(m[2])) * 1000, text }));
            }).sort((a, b) => a.at - b.at);
        } catch (_) {}
    }

    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const position = () => {
        if (!state?.track) return 0;
        const p = state.position + (state.playing ? (performance.now() - seenAt) / 1000 : 0);
        return Math.max(0, Math.min(p, state.length || p));
    };

    function loadArt(key) {
        if (song !== key || !state?.track?.artwork) return;
        const img = new Image();
        img.onload = () => {
            if (song !== key) return;
            $('cover').src = img.src;
            try {
                // The most colourful of the cover's colours, lifted until it shows on black.
                const [r, g, b] = thief.getPalette(img, 5).sort((a, c) => (Math.max(...c) - Math.min(...c)) - (Math.max(...a) - Math.min(...a)))[0];
                const lift = Math.max(1, 190 / Math.max(r, g, b, 1));
                document.documentElement.style.setProperty('--accent', `rgb(${[r, g, b].map((v) => Math.min(255, Math.round(v * lift)))})`);
            } catch (_) {}
        };
        img.src = `/api/art?app=${encodeURIComponent(state.app)}&n=${Date.now()}`;
    }

    function progress() {
        const at = position(), part = state?.length ? at / state.length : 0;
        if (!dragging) {
            $('seek').value = Math.round(part * 1000);
            $('seek').style.setProperty('--v', `${part * 100}%`);
            $('now').textContent = fmt(at);
        }
        $('total').textContent = fmt(state?.length || 0);
    }

    function render() {
        const t = state?.track;
        body.classList.toggle('idle', !t);
        body.classList.toggle('playing', !!t && state.playing);
        $('title').textContent = t ? t.title || 'Untitled' : 'Nothing playing';
        tellLine();
        $('play-shape').setAttribute('d', t && state.playing ? 'M6 5h4v14H6zM14 5h4v14h-4z' : 'M8 5v14l11-7z');
        $('play').disabled = !t || !state.can.toggle;
        $('prev').disabled = !t || !state.can.previous;
        $('next').disabled = !t || !state.can.next;
        $('seek').disabled = !t || !state.can.seek;
        progress();
    }

    async function poll() {
        try {
            const next = await (await fetch('/api/now' + (chosen ? `?app=${encodeURIComponent(chosen)}` : ''))).json();
            state = next;
            seenAt = performance.now();
            chosen = next.app || null;
            const key = next.track ? `${next.app}|${next.track.title}|${next.track.artist}` : null;
            if (key !== song) {
                song = key;
                $('cover').removeAttribute('src');
                lines = [];
                changedAt = performance.now();
                if (key) loadLyrics(key);
                [0, 700, 2000].forEach((ms) => setTimeout(() => loadArt(key), ms));
            }
            render();
        } catch (_) {}
    }

    function loop() {
        clearTimeout(timer);
        if (!shown) return;
        poll().finally(() => { clearTimeout(timer); if (shown) timer = setTimeout(loop, 400); });
    }

    window.setShown = (on) => {
        shown = on;
        body.classList.remove('large');
        if (on) { chosen = null; volume = null; loop(); } else clearTimeout(timer);
    };

    async function send(action, seconds) {
        try {
            await fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mixora': '1' }, body: JSON.stringify({ action, seconds, app: state?.app }) });
        } catch (_) {}
        setTimeout(loop, 120);
    }

    /* Grow under the pointer, shrink a moment after it leaves. */
    function grow(on) {
        clearTimeout(shrink);
        if (on && !state?.track) return;
        body.classList.toggle('large', on);
        api()?.expand(on);
    }
    document.documentElement.addEventListener('mouseenter', () => grow(true));
    document.documentElement.addEventListener('mouseleave', () => { clearTimeout(shrink); shrink = setTimeout(() => { if (!dragging) grow(false); }, 500); });

    /* Scroll over the island to turn that app up or down. */
    let turning = false;
    document.addEventListener('wheel', async (e) => {
        const app = state?.app;
        if (!app || !e.deltaY || turning) return;
        turning = true;
        try {
            if (volume?.app !== app || performance.now() > volume.until) {
                const now = (await (await fetch(`/api/volume?app=${encodeURIComponent(app)}`)).json()).volume;
                volume = now && { app, level: now.muted ? 0 : now.level };
            }
            if (volume) {
                volume.level = Math.max(0, Math.min(1, volume.level + (e.deltaY < 0 ? .05 : -.05)));
                volume.until = performance.now() + 2000;
                await fetch('/api/volume', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mixora': '1' }, body: JSON.stringify({ app, level: volume.level, muted: false }) });
                notice = { text: `Volume ${Math.round(volume.level * 100)}%`, until: performance.now() + 1500 };
                tellLine();
            }
        } catch (_) {}
        turning = false;
    }, { passive: true });

    $('play').addEventListener('click', () => send(state.playing ? 'pause' : 'play'));
    $('prev').addEventListener('click', () => send('previous'));
    $('next').addEventListener('click', () => send('next'));
    $('seek').addEventListener('input', (e) => {
        dragging = true;
        e.target.style.setProperty('--v', `${e.target.value / 10}%`);
        $('now').textContent = fmt(e.target.value / 1000 * state.length);
    });
    $('seek').addEventListener('change', (e) => { dragging = false; send('seek', Number((e.target.value / 1000 * state.length).toFixed(2))); });
    $('art').addEventListener('click', () => api()?.open());
    $('close').addEventListener('click', () => api()?.dismiss());
    setInterval(() => { if (shown && state) { progress(); tellLine(); } }, 250);

    /* The saved choice lives in the browser storage both windows share. */
    window.addEventListener('pywebviewready', () => {
        try { api().mode(JSON.parse(localStorage.getItem('anywhere.prefs'))?.island || 'away'); } catch (_) {}
    });
})();
