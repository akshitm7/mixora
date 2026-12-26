/* Mixora — the thing on screen you can grab. Three looks (turntable, cover,
   cassette) share one behaviour: it moves with the music, and dragging it moves
   through the song. Used by the player and the welcome page demo. */
(() => {
    'use strict';
    const SECONDS_PER_TURN = 10;   // one full turn of the record
    const SECONDS_PER_WIDTH = 30;  // one drag across the cover or cassette
    const SPIN = 200;              // record speed, degrees per second

    // Tonearm geometry, in a 112 x 100 box with the record centred at (50,50).
    const C = { x: 50, y: 50 }, P = { x: 104, y: 9 }, ARM = 61;
    const OUTER = 47, INNER = 33, REST = 55;

    /** Where the needle sits when it is `r` from the record's centre. */
    function needleAt(r) {
        const dx = P.x - C.x, dy = P.y - C.y, d = Math.hypot(dx, dy);
        const a = (r * r - ARM * ARM + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, r * r - a * a));
        return { x: C.x + (a * dx - h * dy) / d, y: C.y + (a * dy + h * dx) / d };
    }

    const still = () => document.body.dataset.motion === 'reduced'
        || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function create(root, hooks = {}) {
        const $ = (s) => root.querySelector(s);
        const disc = $('.disc'), label = $('.label'), armLine = $('.arm-line'), head = $('.arm-head');
        const cover = $('.look-cover'), coverImg = $('.look-cover img'), tapeImg = $('.art-svg');
        const reels = [$('.reel-l'), $('.reel-r')], spools = [$('.spool-l'), $('.spool-r')];
        let angle = 0, speed = 0, drag = null, armRadius = REST, trackKey = null;
        let shownArm = -1, shownSpool = -1;

        const angleFrom = (el, e) => {
            const r = el.getBoundingClientRect();
            return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
        };

        root.querySelectorAll('[data-scratch]').forEach((el) => {
            const turning = el.dataset.scratch === 'turn';
            el.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                drag = { el, last: turning ? angleFrom(el, e) : e.clientX, ms: 0, moved: false };
                el.setPointerCapture(e.pointerId);
            });
            el.addEventListener('pointermove', (e) => {
                if (!drag || drag.el !== el) return;
                let ms, degrees;
                if (turning) {
                    const now = angleFrom(el, e);
                    degrees = ((now - drag.last + 540) % 360) - 180;
                    drag.last = now;
                    ms = degrees / 360 * SECONDS_PER_TURN * 1000;
                } else {
                    const fraction = (e.clientX - drag.last) / el.clientWidth;
                    drag.last = e.clientX;
                    ms = fraction * SECONDS_PER_WIDTH * 1000;
                    degrees = ms / 1000 * SPIN;
                }
                drag.ms += ms;
                angle += degrees;
                if (!drag.moved && Math.abs(drag.ms) > 150) { drag.moved = true; hooks.scratchStart && hooks.scratchStart(); }
                if (drag.moved) hooks.scratch && hooks.scratch(drag.ms, degrees);
            });
            const release = () => {
                if (!drag || drag.el !== el) return;
                const d = drag; drag = null;
                if (d.moved) hooks.scratchEnd && hooks.scratchEnd(d.ms);
                else hooks.tap && hooks.tap();
            };
            el.addEventListener('pointerup', release);
            el.addEventListener('pointercancel', release);
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hooks.tap && hooks.tap(); }
            });
        });

        /** Call every frame. `progress` is 0..1, or null when nothing is loaded.
            `rate` (1 = normal speed) lets the caller drive the spin, e.g. after a flick. */
        function frame(dt, playing, progress, rate) {
            const style = document.body.dataset.style;
            const moving = playing && !drag && !still();
            if (rate !== undefined) speed = still() ? 0 : rate * SPIN;
            else speed += ((moving ? SPIN : 0) - speed) * Math.min(1, dt * 3); // motor spin-up and coast
            if (!drag) angle = (angle + speed * dt) % 360;
            const p = progress === null ? 0 : Math.max(0, Math.min(1, progress));

            if (style === 'cover') {
                cover.classList.toggle('playing', playing);
                return;
            }
            if (style === 'cassette') {
                reels.forEach((r, i) => r.setAttribute('transform', `rotate(${angle.toFixed(1)} ${i ? 110 : 50} 44)`));
                // Tape moves from the left spool to the right as the song goes on.
                const rounded = Math.round(p * 500);
                if (rounded !== shownSpool) {
                    shownSpool = rounded;
                    spools[0].setAttribute('r', Math.sqrt(256 - p * 207).toFixed(2));
                    spools[1].setAttribute('r', Math.sqrt(49 + p * 207).toFixed(2));
                }
                return;
            }
            disc.style.transform = `rotate(${angle.toFixed(2)}deg)`;
            const goal = progress === null ? REST : OUTER - (OUTER - INNER) * p;
            armRadius += (goal - armRadius) * Math.min(1, dt * 5);
            if (Math.abs(armRadius - shownArm) < 0.02) return; // the arm hasn't visibly moved
            shownArm = armRadius;
            const n = needleAt(armRadius);
            armLine.setAttribute('d', `M${P.x} ${P.y} L${n.x.toFixed(2)} ${n.y.toFixed(2)}`);
            const tilt = Math.atan2(n.y - P.y, n.x - P.x) * 180 / Math.PI;
            head.setAttribute('transform', `translate(${n.x.toFixed(2)} ${n.y.toFixed(2)}) rotate(${tilt.toFixed(1)})`);
        }

        /** Change what's on: the old one slides away and the new one drops in. */
        function setRecord(key, art) {
            if (key === trackKey) return;
            const first = trackKey === null;
            trackKey = key;
            [label, coverImg].forEach((img) => { if (art) img.src = art; else img.removeAttribute('src'); });
            if (art) tapeImg.setAttribute('href', art); else tapeImg.removeAttribute('href');
            if (!first && root.animate && !still()) {
                root.animate(
                    [{ transform: 'translateX(-6%) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                    { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' });
            }
        }

        return { frame, setRecord, get dragging() { return !!(drag && drag.moved); } };
    }

    window.MixoraDeck = { create };
})();
