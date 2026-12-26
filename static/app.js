/* Mixora Anywhere: SpotifyMP's player, fed by Windows instead of Spotify. */
(() => {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const body = document.body;
    const thief = window.ColorThief ? new window.ColorThief() : null;
    let chosen = null, state = null, seenAt = 0, song = null, palette = null;
    let scratchFrom = null, dragAt = null, shown = '', deck = null;
    let wantPlaying = null, wantSeek = null, wantSong = null; // shown until the app catches up
    let pendingHistory = null;
    let lastTrackAt = 0;

    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const playing = () => (wantPlaying ? wantPlaying.value : !!state?.playing);
    const position = () => {
        if (!state?.track) return 0;
        const from = wantSeek ?? { seconds: state.position, at: seenAt };
        const p = from.seconds + (playing() ? (performance.now() - from.at) / 1000 : 0);
        return Math.max(0, Math.min(p, state.length || p));
    };
    const songKey = (d) => `${d.app}|${d.track.title}|${d.track.artist}`;

    function toast(text) {
        if ([...$('toasts').children].some((n) => n.textContent === text)) return;
        const t = document.createElement('div');
        t.className = 'toast';
        t.textContent = text;
        $('toasts').append(t);
        setTimeout(() => t.remove(), 3000);
    }

    async function send(action, seconds) {
        try {
            const res = await fetch('/api/command', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Mixora': '1' },
                body: JSON.stringify({ action, seconds, app: state?.app }),
            });
            if (!(await res.json()).ok) {
                wantPlaying = wantSeek = wantSong = null;
                toast("The music app didn't accept that");
                render();
            }
        } catch (_) { toast('Lost contact. Is app.py still running?'); }
        setTimeout(poll, 120);
    }

    async function openPlayer(player, name) {
        try {
            const res = await fetch('/api/open', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Mixora': '1' },
                body: JSON.stringify({ player }),
            });
            const data = await res.json();
            toast(data.ok ? `Opening ${name}${data.where === 'website' ? ' in your browser' : ''}. Press play there.` : `Couldn't open ${name}`);
        } catch (_) { toast('Lost contact. Is app.py still running?'); }
    }

    async function findSong({ title, artist }) {
        try {
            const res = await fetch('/api/find', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Mixora': '1' },
                body: JSON.stringify({ title, artist }),
            });
            const data = await res.json();
            toast(data.ok ? `Searching Spotify for it${data.where === 'website' ? ' in your browser' : ''}. Press play there.` : "Couldn't open Spotify");
        } catch (_) { toast('Lost contact. Is app.py still running?'); }
    }

    function toggle() {
        if (!state?.track || !state.can.toggle) return;
        const at = position(), value = !playing(), now = performance.now();
        wantSeek = { seconds: at, at: now, until: now + 2500 };
        wantPlaying = { value, until: now + 2500 };
        render();
        send(value ? 'play' : 'pause');
    }
    function step(action) {
        if (!state?.track || !state.can[action]) return;
        wantSong = { from: song, until: performance.now() + 2500, action };
        send(action);
    }
    function seek(seconds) {
        if (!state?.track || !state.can.seek) return;
        const target = Math.max(0, Math.min(seconds, state.length));
        const now = performance.now();
        wantSeek = { seconds: target, at: now, until: now + 3000 };
        send('seek', Number(target.toFixed(2)));
    }

    /* ─── Colours: the same two album-art looks as SpotifyMP ─── */
    const PAPER = '#FFF7EA', BLACK = '#120D0B';
    function applyTheme() {
        const root = document.documentElement.style;
        const theme = window.MixoraPrefs.get().theme;
        ['--ink', '--text', '--accent', '--surface'].forEach((v) => root.removeProperty(v));
        if ((theme !== 'match' && theme !== 'soft') || !palette) return;
        const vivid = (c) => c.get('hsl.s') * (1 - Math.abs(c.get('hsl.l') - 0.5));
        const ranked = [...palette].sort((a, b) => vivid(b) - vivid(a));
        const lead = ranked[0];
        const towards = (c, other, target, against) => {
            for (let i = 0; i < 24 && chroma.contrast(c, against) < target; i++) c = chroma.mix(c, other, 0.08, 'rgb');
            return c;
        };
        let ground, text, accent;
        if (theme === 'match') {
            ground = vivid(lead) > 0.25 ? lead : palette[0];
            text = chroma.contrast(ground, PAPER) >= chroma.contrast(ground, BLACK) ? chroma(PAPER) : chroma(BLACK);
            const darken = text.luminance() > 0.5;
            ground = towards(ground, darken ? '#000' : '#fff', 7, text);
            accent = ranked.find((c) => chroma.contrast(c, ground) >= 3.2) || text;
        } else {
            ground = chroma.mix(lead, '#121114', 0.8, 'rgb');
            text = chroma('#F2EEE8');
            accent = towards(lead, '#fff', 4.5, ground);
        }
        root.setProperty('--ink', ground.hex());
        root.setProperty('--text', text.hex());
        root.setProperty('--accent', accent.hex());
        root.setProperty('--surface', chroma.mix(ground, text.luminance() > 0.5 ? '#000' : '#fff', 0.16, 'rgb').hex());
    }

    /* ─── History ─── */
    let history = [];
    try { history = JSON.parse(localStorage.getItem('anywhere.history')) || []; } catch (_) {}
    function renderHistory() {
        $('history').replaceChildren(...history.map((h) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'card';
            card.title = `Find ${h.title} in Spotify`;
            card.addEventListener('click', () => findSong(h));
            const img = document.createElement('img');
            img.alt = '';
            if (h.art) img.src = h.art;
            const name = document.createElement('span');
            name.className = 'card-name';
            name.textContent = h.title;
            const sub = document.createElement('span');
            sub.className = 'card-sub';
            sub.textContent = [h.artist, h.app, new Date(h.when).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(', ');
            card.append(img, name, sub);
            return card;
        }));
    }
    function remember(entry) {
        const last = history[0];
        if (last && last.title === entry.title && last.artist === entry.artist) return;
        history = [entry, ...history].slice(0, 60);
        try { localStorage.setItem('anywhere.history', JSON.stringify(history)); } catch (_) {}
        renderHistory();
    }
    function thumbnail(img) {
        const c = document.createElement('canvas');
        c.width = c.height = 168;
        c.getContext('2d').drawImage(img, 0, 0, 168, 168);
        return c.toDataURL('image/jpeg', 0.7);
    }

    /* ─── Song changes ─── */
    const ART_CHECKS = [600, 1500, 3500]; // ms after a change
    let artMark = '', artUrl = '', artTimers = [];

    /** Apps often publish the new title before the new cover, so look again a few times. */
    async function loadArt(key, app, entry) {
        let blob;
        try {
            const res = await fetch(`/api/art?app=${encodeURIComponent(app)}&n=${Date.now()}`);
            if (!res.ok) return;
            blob = await res.blob();
        } catch (_) { return; }
        if (song !== key) return;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let hash = bytes.length;
        for (let i = 0; i < bytes.length; i++) hash = (hash * 31 + bytes[i]) | 0;
        const mark = `${key}|${hash}`;
        if (mark === artMark || song !== key) return;
        artMark = mark;
        if (artUrl) URL.revokeObjectURL(artUrl);
        artUrl = URL.createObjectURL(blob);
        deck.setRecord(mark, artUrl);
        $('mini-cover').src = artUrl;
        const img = new Image();
        img.onload = () => {
            if (song !== key || artMark !== mark) return;
            entry.art = thumbnail(img);
            if (history[0]?.title === entry.title) { history[0].art = entry.art; renderHistory(); }
            try { palette = thief.getPalette(img, 6).map(([r, g, b]) => chroma(r, g, b)); } catch (_) {}
            applyTheme();
        };
        img.src = artUrl;
    }

    function changeSong(next) {
        const key = songKey(next);
        if (key === song) return;
        song = key;
        wantSeek = null;
        artTimers.forEach(clearTimeout);
        const t = next.track;
        const appName = next.apps.find((a) => a.id === next.app)?.name || '';
        const entry = { title: t.title || 'Untitled', artist: t.artist, app: appName, when: Date.now() };
        // Wait a few seconds so skipped songs don't fill the history.
        clearTimeout(pendingHistory);
        // Browsers report videos too. Only music-like things are saved or looked up:
        // it has an artist and lasts between 1 and 12 minutes.
        const music = !!t.artist && next.length >= 60 && next.length <= 720;
        if (music) pendingHistory = setTimeout(() => { if (song === key) remember(entry); }, 5000);
        if (t.artwork) {
            loadArt(key, next.app, entry);
            artTimers = ART_CHECKS.map((ms) => setTimeout(() => loadArt(key, next.app, entry), ms));
        } else {
            artMark = '';
            palette = null;
            deck.setRecord(key, '');
            $('mini-cover').removeAttribute('src');
            applyTheme();
        }
        window.MixoraLyrics.load(music ? {
            id: key, name: t.title, artist: t.artist, artists: t.artist, album: t.album,
            duration_ms: Math.round(next.length * 1000),
        } : null);
    }

    function render() {
        const t = state?.track;
        body.classList.toggle('is-idle', !t);
        $('idle').hidden = !!t;
        $('now-info').hidden = !t;
        const appName = state?.apps.find((a) => a.id === state.app)?.name;
        $('device-name').textContent = appName || 'No music app';
        $('device-pill').classList.toggle('live', !!t);
        $('title').textContent = t ? t.title || 'Untitled' : '';
        $('title').classList.toggle('long', !!t && t.title.length > 22);
        $('artist').textContent = t ? t.artist || 'Unknown artist' : '';
        $('mini-title').textContent = t ? t.title : '—';
        $('mini-artist').textContent = t ? t.artist : '';
        $('context-label').textContent = t?.album || '';
        $('play-icon').setAttribute('href', playing() ? '#i-pause' : '#i-play');
        $('play-btn').disabled = !t || !state.can.toggle;
        $('prev-btn').disabled = !t || !state.can.previous;
        $('next-btn').disabled = !t || !state.can.next;
        $('shuffle-btn').disabled = !t || !state.can.shuffle;
        $('repeat-btn').disabled = !t || !state.can.repeat;
        $('shuffle-btn').classList.toggle('on', !!state?.shuffle);
        $('repeat-btn').classList.toggle('on', !!state?.repeat);
        $('repeat-one').hidden = state?.repeat !== 1;
    }

    let busy = false;
    async function poll() {
        if (busy) return;
        busy = true;
        try {
            const next = await (await fetch('/api/now' + (chosen ? `?app=${encodeURIComponent(chosen)}` : ''))).json();
            const now = performance.now();
            // Between two songs an app can briefly report nothing. Don't flash the empty screen.
            const gap = !next.track || (chosen && next.app !== chosen);
            if (gap && state?.track && now - lastTrackAt < 1500) return;
            if (next.track) lastTrackAt = now;
            state = next;
            seenAt = now;
            chosen = next.app || null; // stick with one app, so pausing it doesn't jump to another
            if (wantPlaying && (next.playing === wantPlaying.value || now > wantPlaying.until)) wantPlaying = null;
            if (wantSeek && (now > wantSeek.until || Math.abs(next.position - position()) < 1.5)) wantSeek = null;
            if (next.track) {
                if (wantSong && (songKey(next) !== wantSong.from || now > wantSong.until)) {
                    if (songKey(next) === wantSong.from && wantSong.action === 'previous' && next.position > 3) toast("This app didn't go back a song");
                    wantSong = null;
                }
                changeSong(next);
            } else if (song) {
                song = null;
                window.MixoraLyrics.load(null);
            }
            render();
        } catch (_) {
            toast('Lost contact. Is app.py still running?');
        } finally { busy = false; }
    }

    /* ─── Volume: the playing app's own, as in the Windows volume mixer ─── */
    let vol = null, volHeld = 0, volBusy = false, volNext = null;
    function renderVolume() {
        $('volume-box').hidden = !state?.track || !vol;
        if (!vol) return;
        const shownLevel = vol.muted ? 0 : Math.round(vol.level * 100);
        $('volume').value = shownLevel;
        $('volume').style.setProperty('--v', `${shownLevel}%`);
        $('volume').title = `${shownLevel}%`;
        $('volume-icon').setAttribute('href', shownLevel ? '#i-volume' : '#i-mute');
        $('mute-btn').setAttribute('aria-pressed', String(vol.muted));
    }
    async function readVolume() {
        const app = state?.app;
        if (!app || performance.now() < volHeld) return renderVolume();
        try {
            const data = await (await fetch(`/api/volume?app=${encodeURIComponent(app)}`)).json();
            if (app === state?.app && performance.now() >= volHeld) vol = data.volume;
        } catch (_) {}
        renderVolume();
    }
    /** One request at a time: while dragging, only the latest level matters. */
    async function writeVolume(change) {
        if (!vol || !state?.app) return;
        Object.assign(vol, change);
        volHeld = performance.now() + 1500;
        renderVolume();
        volNext = { ...volNext, ...change, app: state.app };
        if (volBusy) return;
        volBusy = true;
        while (volNext) {
            const body = volNext;
            volNext = null;
            try {
                const res = await fetch('/api/volume', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mixora': '1' }, body: JSON.stringify(body) });
                if (!(await res.json()).ok) toast("Couldn't change that app's volume");
            } catch (_) { toast('Lost contact. Is app.py still running?'); }
        }
        volBusy = false;
    }
    const setLevel = (level) => writeVolume({ level: Math.max(0, Math.min(1, level)), muted: false });
    const toggleMute = () => vol && writeVolume({ muted: !vol.muted });

    /* ─── Which music app ─── */
    const pop = $('device-pop');
    const closeApps = () => { pop.hidden = true; $('device-pill').setAttribute('aria-expanded', 'false'); };
    function openApps() {
        const list = state?.apps || [];
        $('device-list').replaceChildren(...list.map((a) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'dev-row' + (a.id === state.app ? ' active' : '');
            b.textContent = a.name;
            b.addEventListener('click', () => { chosen = a.id; lastTrackAt = 0; song = null; wantPlaying = wantSeek = wantSong = null; closeApps(); poll(); });
            return b;
        }));
        if (!list.length) $('device-list').textContent = 'No music app is playing.';
        pop.hidden = false;
        $('device-pill').setAttribute('aria-expanded', 'true');
    }

    function onKey(e) {
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target.matches?.('input, textarea, select')) return;
        const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        const done = (fn) => { e.preventDefault(); fn(); };
        const prefs = window.MixoraPrefs;
        if (key === 'Escape') { window.pywebview?.api?.fullscreen(false); closeApps(); $('help').hidden = true; prefs.toggleSettings(false); return; }
        switch (key) {
            case ' ': return done(toggle);
            case 'ArrowLeft': return done(() => (e.shiftKey ? step('previous') : seek(position() - 5)));
            case 'ArrowRight': return done(() => (e.shiftKey ? step('next') : seek(position() + 5)));
            case 'ArrowUp': case 'ArrowDown':
                if (!vol || prefs.get().mode === 'history') return;
                return done(() => setLevel((vol.muted ? 0 : vol.level) + (key === 'ArrowUp' ? .05 : -.05)));
            case 'm': return done(toggleMute);
            case 'v': return done(prefs.cycleMode);
            case 'c': return done(() => prefs.toggleSettings());
            case 'f': return done(prefs.toggleFullscreen);
            case 'd': return done(() => (pop.hidden ? openApps() : closeApps()));
            case '?': return done(() => { $('help').hidden = !$('help').hidden; });
        }
    }

    /* ─── Scrub bar ─── */
    function bindScrub() {
        const el = $('scrub');
        const at = (x) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (state?.length || 0); };
        let held = false;
        el.addEventListener('pointerdown', (e) => {
            if (!state?.track || !state.can.seek) return;
            held = true; dragAt = at(e.clientX); el.classList.add('dragging'); el.setPointerCapture(e.pointerId);
        });
        el.addEventListener('pointermove', (e) => { if (held) dragAt = at(e.clientX); });
        const end = () => { if (!held) return; held = false; el.classList.remove('dragging'); seek(dragAt); dragAt = null; };
        el.addEventListener('pointerup', end);
        el.addEventListener('pointercancel', end);
    }

    let last = 0;
    function frame(ts) {
        const dt = Math.min(.05, (ts - last) / 1000 || 0);
        last = ts;
        const at = dragAt ?? position();
        const part = state?.length ? at / state.length : null;
        deck.frame(dt, !!state?.track && playing(), part);
        $('scrub-fill').style.width = `${(part || 0) * 100}%`;
        $('scrub-thumb').style.left = `${(part || 0) * 100}%`;
        const clock = `${fmt(at)}|${fmt(state?.length || 0)}`;
        if (clock !== shown) {
            shown = clock;
            $('t-now').textContent = fmt(at);
            $('t-total').textContent = fmt(state?.length || 0);
        }
        window.MixoraLyrics.tick(at * 1000);
        requestAnimationFrame(frame);
    }

    deck = window.MixoraDeck.create($('deck'), {
        tap: toggle,
        scratchStart: () => { if (state?.can.seek) { scratchFrom = dragAt = position(); $('scratch-time').hidden = false; } },
        scratch: (ms) => {
            if (scratchFrom === null) return;
            dragAt = Math.max(0, Math.min(scratchFrom + ms / 1000, state.length));
            $('scratch-time').textContent = fmt(dragAt);
        },
        scratchEnd: () => {
            if (scratchFrom === null) return;
            seek(dragAt); scratchFrom = dragAt = null; $('scratch-time').hidden = true;
        },
    });
    window.MixoraLyrics.onSeek((ms) => seek(ms / 1000));
    window.addEventListener('mixora:prefs', (e) => { if (e.detail.changed === 'theme') applyTheme(); });
    document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openPlayer(b.dataset.open, b.textContent.replace('Open ', ''))));
    $('play-btn').addEventListener('click', toggle);
    $('prev-btn').addEventListener('click', () => step('previous'));
    $('next-btn').addEventListener('click', () => step('next'));
    $('shuffle-btn').addEventListener('click', () => send('shuffle', state.shuffle ? 0 : 1));
    $('repeat-btn').addEventListener('click', () => send('repeat', { 0: 2, 2: 1, 1: 0 }[state.repeat]));
    $('history-clear').addEventListener('click', () => { history = []; try { localStorage.removeItem('anywhere.history'); } catch (_) {} renderHistory(); });
    $('device-pill').addEventListener('click', (e) => { e.stopPropagation(); pop.hidden ? openApps() : closeApps(); });
    $('help-btn').addEventListener('click', () => { $('help').hidden = !$('help').hidden; });
    $('help').addEventListener('click', (e) => { if (e.target === $('help')) $('help').hidden = true; });
    $('scrim').addEventListener('click', () => window.MixoraPrefs.toggleSettings(false));
    document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target)) closeApps(); });
    document.addEventListener('keydown', onKey);
    $('volume').addEventListener('input', (e) => setLevel(e.target.value / 100));
    $('mute-btn').addEventListener('click', toggleMute);
    setInterval(() => { if (!document.hidden) readVolume(); }, 1000);
    bindScrub();
    renderHistory();
    render();
    // Look often, and even more often while waiting for a skip or near the end of a song.
    (function loop() {
        poll().finally(() => {
            const eager = wantSong || (playing() && state?.length && state.length - position() < 3);
            setTimeout(loop, document.hidden ? 3000 : eager ? 80 : 200);
        });
    })();
    requestAnimationFrame(frame);
})();
