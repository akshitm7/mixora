/* Mixora — how it looks and behaves, saved in this browser. */
(() => {
    'use strict';
    const KEY = 'anywhere.prefs';
    const MODES = ['deck', 'lyrics', 'history', 'ambient'];
    const STYLES = ['vinyl', 'cover', 'cassette'];
    const THEMES = ['match', 'soft', 'night', 'midnight', 'forest', 'paper', 'rose', 'sand', 'contrast'];
    const prefs = {
        mode: 'deck', style: 'vinyl', theme: 'match', lyricSize: 'm',
        offset: 0, motion: 'full',
    };
    let chosen = false;
    try {
        Object.assign(prefs, JSON.parse(localStorage.getItem(KEY)) || {});
        chosen = !!localStorage.getItem('anywhere.chosen');
    } catch (_) { chosen = true; }
    if (!MODES.includes(prefs.mode)) prefs.mode = 'deck';
    if (!STYLES.includes(prefs.style)) prefs.style = 'vinyl';
    if (!THEMES.includes(prefs.theme)) prefs.theme = 'match';

    const body = document.body;
    const $ = (id) => document.getElementById(id);

    function apply(changed) {
        body.dataset.mode = prefs.mode;
        body.dataset.style = prefs.style;
        document.documentElement.dataset.theme = prefs.theme;
        body.dataset.lyric = prefs.lyricSize;
        body.dataset.motion = prefs.motion;
        document.querySelectorAll('[data-pref]').forEach((b) => {
            b.setAttribute('aria-pressed', String(prefs[b.dataset.pref] === b.dataset.value));
        });
        const out = $('offset-value');
        if (out) out.textContent = (prefs.offset > 0 ? '+' : '') + (prefs.offset / 1000).toFixed(2) + ' s';
        window.dispatchEvent(new CustomEvent('mixora:prefs', { detail: { changed } }));
        // Layout changed: let the lyrics measure themselves again.
        if (changed === 'mode' || changed === 'lyricSize') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }

    function set(key, value) {
        prefs[key] = value;
        try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (_) {}
        apply(key);
    }

    const cycleMode = () => set('mode', MODES[(MODES.indexOf(prefs.mode) + 1) % MODES.length]);

    function toggleSettings(force) {
        const open = typeof force === 'boolean' ? force : !body.classList.contains('settings-open');
        body.classList.toggle('settings-open', open);
        if (open) setTimeout(() => $('settings').querySelector('button').focus(), 50);
    }

    function toggleFullscreen() {
        // In the desktop app the window does it; in a browser the page can.
        if (window.pywebview?.api?.fullscreen) return void window.pywebview.api.fullscreen();
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
    }

    /* First visit: ask which look they want instead of assuming. */
    function finishWelcome() {
        const box = $('chooser');
        if (!box || box.hidden) return;
        box.hidden = true;
        try { localStorage.setItem('anywhere.chosen', '1'); } catch (_) {}
    }

    document.addEventListener('click', (e) => {
        const choice = e.target.closest('[data-pref]');
        if (choice) set(choice.dataset.pref, choice.dataset.value);
        const step = e.target.closest('[data-offset-step]');
        if (step) set('offset', Math.max(-5000, Math.min(5000, prefs.offset + Number(step.dataset.offsetStep))));
    });
    $('settings-btn').addEventListener('click', () => toggleSettings());
    $('fullscreen-btn').addEventListener('click', toggleFullscreen);
    $('chooser-done').addEventListener('click', finishWelcome);
    $('chooser').addEventListener('keydown', (e) => {
        if (e.key === 'Escape') finishWelcome();
        if (e.key === 'Tab') { // keep focus inside the dialog
            const items = [...$('chooser').querySelectorAll('button')];
            const edge = e.shiftKey ? items[0] : items[items.length - 1];
            if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? items[items.length - 1] : items[0]).focus(); }
        }
        e.stopPropagation(); // player shortcuts wait until the choice is made
    });
    if (!chosen) { $('chooser').hidden = false; $('chooser-done').focus(); }

    /* Ambient view: fade the controls out while the mouse is still. */
    let idleTimer = null;
    function wake() {
        body.classList.remove('ui-hidden');
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            if (prefs.mode === 'ambient' && !body.classList.contains('settings-open')) body.classList.add('ui-hidden');
        }, 2800);
    }
    ['pointermove', 'pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, wake));
    wake();

    window.MixoraPrefs = { get: () => prefs, set, cycleMode, toggleSettings, toggleFullscreen };
    apply();
})();
