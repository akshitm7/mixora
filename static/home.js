/* Mixora home page: one thing to play with, then one way in.
   The music is synthesised here, so nothing is downloaded or borrowed. */
(() => {
    'use strict';
    const SAMPLES = [
        { name: 'Night Bus', ground: '#D3DEE8', accent: '#D8492B', art: ['#D8492B', '#F6C667'], bpm: 84, root: 57,
          chords: [[0,3,7,10],[5,8,12,15],[-2,2,5,9],[3,7,10,14]],
          lines: ['Last bus, window seat', 'the city slides by slow', 'nowhere else to be', 'play that part again'] },
        { name: 'Greenhouse', ground: '#D9E2D2', accent: '#2C6E57', art: ['#2C6E57', '#DDE88A'], bpm: 96, root: 55,
          chords: [[0,4,7,9],[5,9,12,14],[-3,0,4,7],[2,5,9,12]],
          lines: ['Morning through the glass', 'kettle keeping time', 'open every door', 'here it comes around'] },
        { name: 'Plum Season', ground: '#E6D8E2', accent: '#6B3A7E', art: ['#6B3A7E', '#F2A7C3'], bpm: 108, root: 58,
          chords: [[0,3,7,10],[-4,0,3,7],[3,7,10,14],[-2,2,5,8]],
          lines: ['Pocket full of static', 'dancing in the hall', 'turn the whole night up', 'one more and that is all'] },
        { name: 'Blue Hour', ground: '#D5DAEE', accent: '#2F46B5', art: ['#2F46B5', '#9BDCEB'], bpm: 72, root: 53,
          chords: [[0,4,7,11],[-3,0,4,7],[2,5,9,12],[-5,-1,2,5]],
          lines: ['Blue hour on the wire', 'windows going low', 'slow is how it goes', 'stay until it ends'] },
    ];
    const $ = (id) => document.getElementById(id);
    const root = document.documentElement;
    const hint = $('hint'), seek = $('seek'), toggle = $('toggle');
    const NOUN = { vinyl: 'record', cassette: 'tape', cover: 'cover' };

    let audio = null, gain = null, source = null, dir = 1;
    const buffers = [];            // per sample: [forward, reversed]
    let current = 0, position = 0, rate = 0, playing = false, turned = 0;

    /* ─── Synthesis ─── */
    const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

    function compose(rec) {
        const sr = audio.sampleRate, beat = 60 / rec.bpm, length = Math.round(beat * 16 * sr);
        const out = new Float32Array(length);
        let seed = rec.root * 7919;
        const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
        const add = (start, dur, fn) => {
            const from = Math.round(start * sr), n = Math.round(dur * sr);
            for (let i = 0; i < n; i++) out[(from + i) % length] += fn(i / sr); // tails wrap, so the loop is seamless
        };
        const tone = (f, t) => Math.sin(2 * Math.PI * f * t);
        rec.chords.forEach((chord, bar) => {
            const at = bar * 4 * beat;
            chord.forEach((n) => add(at, beat * 4.2, (t) => {
                const env = Math.min(1, t * 6) * Math.exp(-t * .55);
                const f = hz(rec.root + n);
                return (tone(f, t) + .3 * tone(f * 2.003, t)) * env * .05;
            }));
            [0, 1.5, 2.5].forEach((b) => add(at + b * beat, beat * 1.1, (t) => tone(hz(rec.root + chord[0] - 24), t) * Math.exp(-t * 3) * .24));
            [0, 2, 2.75].forEach((b) => add(at + b * beat, .3, (t) => Math.sin(2 * Math.PI * (48 * t + 6 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 11) * .5));
            [1, 3].forEach((b) => add(at + b * beat, .22, (t) => rand() * Math.exp(-t * 22) * .16));
            for (let h = 0; h < 8; h++) add(at + h * beat / 2 + (h % 2) * beat * .08, .05, (t) => rand() * Math.exp(-t * 90) * (h % 2 ? .05 : .08));
            [0.5, 1.75, 3, 3.5].forEach((b, i) => {
                const note = rec.root + 12 + chord[(i + bar) % chord.length];
                add(at + b * beat, .9, (t) => (tone(hz(note), t) + .25 * tone(hz(note) * 3, t) * Math.exp(-t * 9)) * Math.exp(-t * 4.5) * .11);
            });
        });
        for (let i = 0; i < length; i++) {
            const pop = rand() > .9993 ? rand() * .18 : 0;
            out[i] = Math.tanh((out[i] + pop + rand() * .004) * 1.2) * .7;
        }
        const forward = audio.createBuffer(1, length, sr), backward = audio.createBuffer(1, length, sr);
        forward.copyToChannel(out, 0);
        backward.copyToChannel(out.slice().reverse(), 0);
        return [forward, backward];
    }

    /* ─── Playback ─── */
    function startSource() {
        stopSource();
        const [forward, backward] = buffers[current] || (buffers[current] = compose(SAMPLES[current]));
        const buffer = dir > 0 ? forward : backward;
        source = audio.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = Math.max(.01, Math.abs(rate));
        source.connect(gain);
        const offset = dir > 0 ? position : buffer.duration - position;
        source.start(0, ((offset % buffer.duration) + buffer.duration) % buffer.duration);
    }
    function stopSource() { if (source) { source.stop(); source.disconnect(); source = null; } }

    function ensureAudio() {
        if (!audio) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return false;
            audio = new Ctx();
            gain = audio.createGain();
            gain.connect(audio.destination);
        }
        if (audio.state === 'suspended') audio.resume();
        return true;
    }

    /* ─── One hint at a time: press, drag, then the tabs ─── */
    const tried = { press: false, drag: false };
    function guide(did) {
        if (did) tried[did] = true;
        const style = document.body.dataset.style;
        const text = !tried.press ? `Press the ${NOUN[style]}`
            : !tried.drag ? `Now drag it ${style === 'vinyl' ? 'round' : 'sideways'}, or flick it`
            : 'Nice. Now try the tabs above';
        if (hint.textContent !== text) hint.textContent = text;
    }

    function setPlaying(on) {
        if (on && !ensureAudio()) { hint.textContent = "This browser can't play the samples"; return; }
        playing = on;
        if (on && !source) startSource();
        toggle.setAttribute('aria-label', on ? 'Pause' : 'Play');
        $('toggle-icon').setAttribute('d', on ? 'M6 5h4v14H6zM14 5h4v14h-4z' : 'M8 5v14l11-7z');
        guide('press');
    }

    const loopLength = () => (60 / SAMPLES[current].bpm) * 16;
    function jumpTo(seconds) {
        position = seconds;
        if (source) startSource();
        shownSeek = -1;
    }

    const deck = window.MixoraDeck.create(document.getElementById('demo'), {
        tap: () => setPlaying(!playing),
        scratchStart: () => { if (ensureAudio() && !source) startSource(); },
        scratch: (_total, degrees) => { turned += degrees; },
        scratchEnd: () => { if (!playing) setPlaying(true); guide('drag'); },
    });

    /** Original sample sleeves, drawn here. */
    function artFor({ art: [a, b] }, i) {
        const shape = [
            `<circle cx='200' cy='330' r='170' fill='${b}'/><rect y='100' width='400' height='14' fill='${b}'/>`,
            `<path d='M0 250 Q100 170 200 250 T400 250 V400 H0Z' fill='${b}'/>`,
            `<circle cx='150' cy='170' r='105' fill='${b}'/><circle cx='262' cy='250' r='105' fill='${b}' opacity='.5'/>`,
            `<circle cx='200' cy='200' r='120' fill='${b}'/><rect y='200' width='400' height='200' fill='${a}'/><rect y='236' width='400' height='12' fill='${b}'/><rect y='270' width='400' height='8' fill='${b}'/>`,
        ][i];
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(
            `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><rect width='400' height='400' fill='${a}'/>${shape}</svg>`);
    }

    /* ─── The look: shared with the real player through its saved settings ─── */
    const PREFS = 'anywhere.prefs';
    let look = { style: 'vinyl', theme: 'match' };
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS)) || {};
        if (localStorage.getItem('anywhere.chosen')) {
            if (NOUN[saved.style]) look.style = saved.style;
            if (document.querySelector(`[data-look="theme"][data-value="${CSS.escape(saved.theme || '')}"]`)) look.theme = saved.theme;
        }
    } catch (_) {}

    function paint() {
        document.body.dataset.style = look.style;
        root.dataset.theme = look.theme;
        const s = SAMPLES[current];
        const own = { '--ink': s.ground, '--text': '#1C1E24', '--accent': s.accent };
        Object.entries(own).forEach(([k, v]) => (look.theme === 'match' ? root.style.setProperty(k, v) : root.style.removeProperty(k)));
        document.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', String(look[b.dataset.look] === b.dataset.value)));
        guide();
    }
    document.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => {
        look[b.dataset.look] = b.dataset.value;
        paint();
        try {
            const saved = JSON.parse(localStorage.getItem(PREFS)) || {};
            localStorage.setItem(PREFS, JSON.stringify({ ...saved, ...look }));
            localStorage.setItem('anywhere.chosen', '1'); // they've chosen, so the player won't ask again
        } catch (_) {}
    }));

    /* ─── Songs, lyrics, queue ─── */
    let lineNodes = [], shownLine = -1, shownSeek = -1;
    function show(i) {
        current = (i + SAMPLES.length) % SAMPLES.length;
        position = 0;
        const s = SAMPLES[current];
        deck.setRecord('sample' + current, artFor(s, current));
        $('song-name').textContent = s.name;
        lineNodes = s.lines.map((text, n) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.addEventListener('click', () => { jumpTo(n / s.lines.length * loopLength()); if (!playing) setPlaying(true); });
            return b;
        });
        $('lines').replaceChildren(...lineNodes);
        shownLine = shownSeek = -1;
        rows.forEach((r, n) => {
            const ahead = (n - current + SAMPLES.length) % SAMPLES.length;
            r.el.classList.toggle('current', !ahead);
            r.el.style.order = ahead;
            r.when.textContent = ahead === 0 ? 'Playing' : 'Sample';
        });
        paint();
        if (source) startSource();
    }
    const rows = SAMPLES.map((s, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        const img = document.createElement('img');
        img.alt = '';
        img.src = artFor(s, i);
        const name = document.createElement('b');
        name.textContent = s.name;
        const when = document.createElement('span');
        el.append(img, name, when);
        el.addEventListener('click', () => { if (i !== current) show(i); if (!playing) setPlaying(true); });
        $('songs').append(el);
        return { el, when };
    });
    function swap(step) { show(current + step); if (!playing) setPlaying(true); }

    /* ─── Tabs ─── */
    const tabs = [...document.querySelectorAll('[role=tab]')];
    function openTab(tab, focus) {
        tabs.forEach((t) => {
            const on = t === tab;
            t.setAttribute('aria-selected', String(on));
            t.tabIndex = on ? 0 : -1;
            $(t.getAttribute('aria-controls')).hidden = !on;
        });
        if (focus) tab.focus();
        const strip = tab.parentElement;
        strip.scrollLeft = tab.offsetLeft - strip.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
    }
    tabs.forEach((t, i) => {
        t.addEventListener('click', () => openTab(t));
        t.addEventListener('keydown', (e) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (step) { e.preventDefault(); openTab(tabs[(i + step + tabs.length) % tabs.length], true); }
        });
    });

    let last = 0;
    function frame(ts) {
        const dt = Math.min(.05, (ts - last) / 1000 || 0);
        last = ts;
        const length = loopLength();
        if (deck.dragging) {
            const hand = dt ? turned / (dt * 200) : 0; // sound follows the hand
            rate += (hand - rate) * Math.min(1, dt * 30);
        } else {
            rate += ((playing ? 1 : 0) - rate) * Math.min(1, dt * 2.2); // a flick takes a moment to settle
        }
        rate = Math.max(-5, Math.min(5, rate));
        turned = 0;
        if (source) {
            const way = rate < -.02 ? -1 : rate > .02 ? 1 : dir;
            if (way !== dir) { dir = way; startSource(); }
            source.playbackRate.value = Math.max(.01, Math.abs(rate));
            gain.gain.value = Math.min(1, Math.abs(rate) * 2) * .7;
            position = (((position + rate * dt) % length) + length) % length;
            if (!playing && !deck.dragging && Math.abs(rate) < .03) stopSource();
        }
        const part = position / length;
        deck.frame(dt, playing, source ? part : null, rate);
        const step = Math.round(part * 1000);
        if (step !== shownSeek && document.activeElement !== seek || shownSeek === -1) {
            shownSeek = step;
            seek.value = step;
            seek.style.setProperty('--v', step / 10 + '%');
        }
        const line = Math.min(lineNodes.length - 1, Math.floor(part * lineNodes.length));
        if (line !== shownLine) {
            shownLine = line;
            lineNodes.forEach((n, i) => n.classList.toggle('on', i === line));
        }
        requestAnimationFrame(frame);
    }

    $('prev').addEventListener('click', () => swap(-1));
    $('next').addEventListener('click', () => swap(1));
    toggle.addEventListener('click', () => setPlaying(!playing));
    seek.addEventListener('input', () => {
        seek.style.setProperty('--v', seek.value / 10 + '%');
        jumpTo(seek.value / 1000 * loopLength());
    });
    seek.addEventListener('change', () => seek.blur());
    document.addEventListener('visibilitychange', () => { if (audio) document.hidden ? audio.suspend() : audio.resume(); });
    show(0);
    guide();
    requestAnimationFrame(frame);
})();
