"use strict";
/* ==========================================================================
 * art.js - all the visuals of enemies, bullets, backdrop, title and HUD parts.
 *
 *  - Pure drawing: every function takes ctx and plain numbers. It never reads variables of script.js,
 *    so it is safe to load before script.js / coop.js (CLAUDE.md §1 の読み込み順のルールに触れない).
 *  - No game logic here. Hit boxes, speeds and numbers stay in script.js / config.js.
 *  - Used by script.js (/play) and coop.js (ふたりで協力).
 * ========================================================================== */
const Art = (() => {
    const TAU = Math.PI * 2;

    /* ---------- small helpers ---------- */
    const parse = (c) => {
        if (typeof c !== "string" || c[0] !== "#") return [255, 255, 255];
        if (c.length === 4) return [0, 1, 2].map((i) => parseInt(c[i + 1] + c[i + 1], 16));
        return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    };
    const rgba = (c, a) => {
        const [r, g, b] = parse(c);
        return "rgba(" + r + "," + g + "," + b + "," + a + ")";
    };
    const mixc = (c1, c2, t) => {
        const a = parse(c1),
            b = parse(c2);
        return "rgb(" + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",") + ")";
    };
    const light = (c, t) => mixc(c, "#ffffff", t);
    const dark = (c, t) => mixc(c, "#000000", t);
    const rnd = (i) => {
        const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
        return s - Math.floor(s);
    };
    function rr(ctx, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
    function ngon(ctx, n, r, rot = 0) {
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
            const a = rot + (i * TAU) / n;
            if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
    }
    // a tapered kite blade that starts at (x0, y0) and points to `angle`
    function blade(ctx, x0, y0, angle, len, wid, color, edge) {
        ctx.save();
        ctx.translate(x0, y0);
        ctx.rotate(angle);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, rgba(color, 0.95));
        g.addColorStop(1, rgba(color, 0.12));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * 0.38, -wid / 2);
        ctx.lineTo(len, 0);
        ctx.lineTo(len * 0.38, wid / 2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = rgba(edge || color, 0.75);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    }
    function glowText(ctx, str, x, y, size, o = {}) {
        ctx.save();
        ctx.textAlign = o.align || "center";
        ctx.font = "900 " + size + 'px "Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif';
        if ("letterSpacing" in ctx) ctx.letterSpacing = (o.spacing || 0) + "px";
        if (o.glow) {
            ctx.shadowColor = o.glow;
            ctx.shadowBlur = o.blur || 16;
        }
        if (o.stroke) {
            ctx.lineJoin = "round";
            ctx.strokeStyle = o.stroke;
            ctx.lineWidth = o.strokeW || 5;
            ctx.strokeText(str, x, y);
        }
        ctx.fillStyle = o.fill || "#fff";
        ctx.fillText(str, x, y);
        ctx.restore();
    }

    /* ---------- the 7 boss forms (a normal run uses the first 4) ---------- */
    const STYLES = [
        { main: "#ff4d7d", dark: "#2a0c24", glow: "#ff3b6b", accent: "#ffd9e2", bg0: "#160a20", bg1: "#07070f" }, // 1 demon
        { main: "#b46bff", dark: "#170d36", glow: "#a14dff", accent: "#efdcff", bg0: "#120e2e", bg1: "#07060f" }, // 2 seraph
        { main: "#4db8ff", dark: "#091a36", glow: "#3aa0ff", accent: "#d8f2ff", bg0: "#08172e", bg1: "#05070f" }, // 3 crystal
        { main: "#ffb12e", dark: "#2e1804", glow: "#ff9a1f", accent: "#fff1c4", bg0: "#1e1208", bg1: "#0a0706" }, // 4 sun
        { main: "#3ff0a8", dark: "#06241d", glow: "#2de09a", accent: "#d6fff0", bg0: "#071d1b", bg1: "#05090a" }, // 5 hydra
        { main: "#dfe8ff", dark: "#0f1226", glow: "#9db4ff", accent: "#ffffff", bg0: "#0d1022", bg1: "#04050a" }, // 6 void
        { main: "#ff2d2d", dark: "#14050a", glow: "#ff1f1f", accent: "#ffd0a0", bg0: "#220609", bg1: "#080204" }, // 7 final
    ];
    const style = (form) => STYLES[((form | 0) % STYLES.length + STYLES.length) % STYLES.length];

    /* ---------- backdrop ---------- */
    function backdrop(ctx, W, H, frame, form = 0) {
        const st = style(form);
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, st.bg0);
        g.addColorStop(1, st.bg1);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        // slow nebula clouds
        for (let i = 0; i < 3; i++) {
            const nx = W / 2 + Math.sin(frame * 0.0021 + i * 2.1) * W * 0.3;
            const ny = H * (0.18 + 0.3 * i) + Math.cos(frame * 0.0017 + i * 1.3) * 28;
            const nr = Math.max(W, 480) * 0.55;
            const gr = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
            gr.addColorStop(0, rgba(i === 1 ? st.main : st.glow, 0.13));
            gr.addColorStop(1, rgba(st.glow, 0));
            ctx.fillStyle = gr;
            ctx.fillRect(0, 0, W, H);
        }
        // 3 star layers (far = slow and dim, near = fast streaks)
        const layers = [
            [34, 0.12, 1, 0.35],
            [24, 0.42, 1.5, 0.55],
            [14, 1.3, 1.5, 0.75],
        ];
        layers.forEach(([n, sp, sz, al], L) => {
            for (let i = 0; i < n; i++) {
                const x = rnd(i + L * 100) * W;
                const y = (((rnd(i * 3 + L * 50 + 7) * H + frame * sp) % H) + H) % H;
                const tw = 0.6 + 0.4 * Math.sin(frame * 0.04 + i * 1.7);
                ctx.fillStyle = L === 2 ? rgba(light(st.main, 0.7), al * tw) : "rgba(190,214,255," + al * tw + ")";
                ctx.fillRect(x, y, sz, L === 2 ? 5 : sz);
            }
        });
        // vignette
        const v = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.3, W / 2, H * 0.45, Math.max(W, H) * 0.78);
        v.addColorStop(0, "rgba(0,0,0,0)");
        v.addColorStop(1, "rgba(0,0,0,0.5)");
        ctx.fillStyle = v;
        ctx.fillRect(0, 0, W, H);
    }

    /* ---------- bullets (pre-rendered sprites: thousands of bullets stay cheap) ---------- */
    const sprites = new Map();
    function makeCanvas(w, h) {
        try {
            const c = document.createElement("canvas");
            if (!c || !c.getContext) return null;
            c.width = w;
            c.height = h;
            const g = c.getContext("2d");
            return g ? { c, g } : null;
        } catch (e) {
            return null;
        }
    }
    function bulletSprite(color, r, soft) {
        const key = color + "|" + r.toFixed(1) + "|" + (soft ? 1 : 0);
        if (sprites.has(key)) return sprites.get(key);
        const pad = Math.ceil(r * 1.7 + 6),
            S = 2,
            m = makeCanvas(pad * 2 * S, pad * 2 * S);
        if (!m) {
            sprites.set(key, null);
            return null;
        }
        const g = m.g,
            c = pad;
        g.scale(S, S);
        let gr = g.createRadialGradient(c, c, r * 0.5, c, c, pad);
        gr.addColorStop(0, rgba(color, 0.5));
        gr.addColorStop(1, rgba(color, 0));
        g.fillStyle = gr;
        g.beginPath();
        g.arc(c, c, pad, 0, TAU);
        g.fill();
        gr = g.createRadialGradient(c - r * 0.3, c - r * 0.35, r * 0.1, c, c, r);
        gr.addColorStop(0, "#ffffff");
        gr.addColorStop(0.3, light(color, 0.45));
        gr.addColorStop(0.75, color);
        gr.addColorStop(1, dark(color, 0.45));
        g.fillStyle = gr;
        g.beginPath();
        g.arc(c, c, r, 0, TAU);
        g.fill();
        if (soft) {
            // 吸える弾: bright ring + hollow-looking body
            g.strokeStyle = "rgba(220,255,248,.95)";
            g.lineWidth = 1.4;
            g.beginPath();
            g.arc(c, c, r + 3.2, 0, TAU);
            g.stroke();
        } else {
            // 吸えない弾: dark outline + white core
            g.strokeStyle = "rgba(40,0,22,.75)";
            g.lineWidth = 1.4;
            g.beginPath();
            g.arc(c, c, r, 0, TAU);
            g.stroke();
            g.fillStyle = "#fff";
            g.beginPath();
            g.arc(c, c, Math.max(1.5, r * 0.42), 0, TAU);
            g.fill();
        }
        const s = { c: m.c, pad };
        sprites.set(key, s);
        return s;
    }
    function bullet(ctx, x, y, r, color, soft) {
        const s = bulletSprite(color, r, soft);
        if (s) {
            ctx.drawImage(s.c, x - s.pad, y - s.pad, s.pad * 2, s.pad * 2);
            return;
        }
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = soft ? "rgba(220,255,248,.95)" : "#fff";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r + (soft ? 3 : 0), 0, TAU);
        ctx.stroke();
    }
    // a bullet the player shot back: a small comet (s.vx, s.vy = velocity per frame)
    function shot(ctx, x, y, vx, vy, big) {
        const len = big ? 3.4 : 2.6;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const g = ctx.createLinearGradient(x, y, x - vx * len, y - vy * len);
        g.addColorStop(0, big ? "rgba(255,244,200,.95)" : "rgba(255,211,107,.9)");
        g.addColorStop(1, "rgba(255,160,40,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = big ? 8 : 5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - vx * len, y - vy * len);
        ctx.stroke();
        ctx.fillStyle = big ? "#fffbe6" : "#fff0b8";
        ctx.shadowColor = "#ffb12e";
        ctx.shadowBlur = big ? 14 : 8;
        ctx.beginPath();
        ctx.arc(x, y, big ? 5.5 : 3.4, 0, TAU);
        ctx.fill();
        ctx.restore();
    }

    /* ---------- boss ---------- */
    function aura(ctx, st, t, form) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 78);
        g.addColorStop(0, rgba(st.glow, 0.42));
        g.addColorStop(1, rgba(st.glow, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 78, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = rgba(st.main, 0.6);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([2, 7]);
        ctx.lineDashOffset = -t * 0.4;
        ctx.beginPath();
        ctx.arc(0, 0, 47, 0, TAU);
        ctx.stroke();
        if (form >= 3) {
            ctx.setLineDash([16, 10]);
            ctx.lineDashOffset = t * 0.6;
            ctx.strokeStyle = rgba(st.accent, 0.4);
            ctx.beginPath();
            ctx.arc(0, 0, 56, 0, TAU);
            ctx.stroke();
        }
        ctx.restore();
    }
    // things behind / around the body, one set per form
    const PARTS = [
        (ctx, st, t) => {
            // demon: bat wings and horns
            for (const s of [-1, 1]) {
                ctx.save();
                ctx.scale(s, 1);
                const flap = Math.sin(t * 0.06) * 0.12;
                for (let i = 0; i < 3; i++) blade(ctx, 14, -6 + i * 7, -0.95 + i * 0.5 + flap, 74 - i * 10, 20 - i * 2, st.main, st.accent);
                ctx.fillStyle = dark(st.main, 0.5);
                ctx.strokeStyle = st.accent;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(9, -22);
                ctx.lineTo(19, -50);
                ctx.lineTo(23, -20);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
        },
        (ctx, st, t) => {
            // seraph: feathered wings and a halo
            for (const s of [-1, 1]) {
                ctx.save();
                ctx.scale(s, 1);
                const sway = Math.sin(t * 0.05) * 0.08;
                for (let i = 0; i < 4; i++) blade(ctx, 12, -10 + i * 5, -1.3 + i * 0.42 + sway, 64 - i * 7, 15, st.main, st.accent);
                ctx.restore();
            }
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.shadowColor = st.glow;
            ctx.shadowBlur = 12;
            ctx.strokeStyle = st.accent;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(0, -43, 19, 5, 0, 0, TAU);
            ctx.stroke();
            ctx.restore();
        },
        (ctx, st, t) => {
            // crystal: two big spikes and orbiting shards
            blade(ctx, 0, -10, -Math.PI / 2 - 0.55, 58, 16, st.main, st.accent);
            blade(ctx, 0, -10, -Math.PI / 2 + 0.55, 58, 16, st.main, st.accent);
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            for (let i = 0; i < 5; i++) {
                const a = t * 0.025 + (i * TAU) / 5;
                const px = Math.cos(a) * 52,
                    py = Math.sin(a) * 16 + 4;
                ctx.save();
                ctx.translate(px, py);
                ctx.rotate(a);
                ctx.shadowColor = st.glow;
                ctx.shadowBlur = 10;
                ctx.fillStyle = rgba(st.accent, 0.9);
                ctx.beginPath();
                ctx.moveTo(0, -9);
                ctx.lineTo(5, 0);
                ctx.lineTo(0, 9);
                ctx.lineTo(-5, 0);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            ctx.restore();
        },
        (ctx, st, t) => {
            // sun: a rotating mane of spikes
            for (let i = 0; i < 14; i++) {
                const a = t * 0.01 + (i * TAU) / 14;
                const len = i % 2 ? 46 : 60 + Math.sin(t * 0.08 + i) * 3;
                const g = ctx.createLinearGradient(Math.cos(a) * 26, Math.sin(a) * 26, Math.cos(a) * len, Math.sin(a) * len);
                g.addColorStop(0, st.main);
                g.addColorStop(1, rgba(st.accent, 0.1));
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(Math.cos(a - 0.17) * 26, Math.sin(a - 0.17) * 26);
                ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
                ctx.lineTo(Math.cos(a + 0.17) * 26, Math.sin(a + 0.17) * 26);
                ctx.closePath();
                ctx.fill();
            }
        },
        (ctx, st, t) => {
            // hydra: four wriggling tentacles
            [0.25, 0.95, 2.2, 2.9].forEach((base, k) => {
                let x = Math.cos(base) * 22,
                    y = Math.sin(base) * 20,
                    ang = base;
                ctx.lineCap = "round";
                for (let i = 0; i < 10; i++) {
                    ang += Math.sin(t * 0.07 + k * 1.7 + i * 0.6) * 0.24;
                    const nx = x + Math.cos(ang) * 7,
                        ny = y + Math.sin(ang) * 7;
                    ctx.strokeStyle = i % 3 === 2 ? st.accent : mixc(st.main, st.dark, i * 0.05);
                    ctx.lineWidth = 9 - i * 0.7;
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(nx, ny);
                    ctx.stroke();
                    x = nx;
                    y = ny;
                }
                ctx.save();
                ctx.globalCompositeOperation = "lighter";
                ctx.fillStyle = st.accent;
                ctx.shadowColor = st.glow;
                ctx.shadowBlur = 10;
                ctx.beginPath();
                ctx.arc(x, y, 3, 0, TAU);
                ctx.fill();
                ctx.restore();
            });
        },
        (ctx, st, t) => {
            // void: broken rings on different tilts and orbiting dots
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            for (let k = 0; k < 3; k++) {
                ctx.save();
                ctx.rotate(t * 0.012 * (k + 1) * (k % 2 ? -1 : 1));
                ctx.scale(1, 0.38 + 0.22 * k);
                ctx.strokeStyle = rgba(st.accent, 0.75);
                ctx.shadowColor = st.glow;
                ctx.shadowBlur = 10;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(0, 0, 46 + k * 9, 0, 4.3 + k * 0.3);
                ctx.stroke();
                ctx.restore();
            }
            for (let i = 0; i < 6; i++) {
                const a = -t * 0.02 + (i * TAU) / 6;
                ctx.fillStyle = st.accent;
                ctx.beginPath();
                ctx.arc(Math.cos(a) * 58, Math.sin(a) * 58, 2.4, 0, TAU);
                ctx.fill();
            }
            ctx.restore();
        },
        (ctx, st, t) => {
            // final: crown, side blades, floating shards
            for (const s of [-1, 1]) {
                ctx.save();
                ctx.scale(s, 1);
                blade(ctx, 16, 0, -0.35 + Math.sin(t * 0.05) * 0.05, 66, 20, st.main, st.accent);
                blade(ctx, 14, 8, 0.45 + Math.sin(t * 0.05) * 0.05, 56, 17, st.main, st.accent);
                ctx.restore();
            }
            const hs = [30, 42, 56, 42, 30];
            for (let i = 0; i < 5; i++) {
                const x = (i - 2) * 11;
                const g = ctx.createLinearGradient(x, -22, x, -22 - hs[i]);
                g.addColorStop(0, st.dark);
                g.addColorStop(1, st.main);
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(x - 6, -20);
                ctx.lineTo(x, -22 - hs[i]);
                ctx.lineTo(x + 6, -20);
                ctx.closePath();
                ctx.fill();
            }
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            for (let i = 0; i < 4; i++) {
                const a = t * 0.03 + (i * TAU) / 4;
                ctx.fillStyle = rgba(st.accent, 0.85);
                ctx.shadowColor = st.glow;
                ctx.shadowBlur = 8;
                ctx.beginPath();
                ctx.moveTo(Math.cos(a) * 54, Math.sin(a) * 54 - 6);
                ctx.lineTo(Math.cos(a) * 54 + 3, Math.sin(a) * 54);
                ctx.lineTo(Math.cos(a) * 54, Math.sin(a) * 54 + 6);
                ctx.lineTo(Math.cos(a) * 54 - 3, Math.sin(a) * 54);
                ctx.closePath();
                ctx.fill();
            }
            ctx.restore();
        },
    ];
    const BODY = [
        // [sides (0 = oval), rx, ry, rotation]
        [0, 27, 29, 0],
        [0, 24, 31, 0],
        [6, 30, 30, Math.PI / 6],
        [0, 28, 28, 0],
        [0, 33, 25, 0],
        [0, 27, 27, 0],
        [8, 30, 30, Math.PI / 8],
    ];
    function bodyPath(ctx, form) {
        const [n, rx, ry, rot] = BODY[((form % 7) + 7) % 7];
        if (n) ngon(ctx, n, rx, rot);
        else {
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
        }
    }
    /**
     * Draw one boss. o = { x, y, form, frame, flash, hpRatio, scale, lookX, lookY }
     *  flash: frames left of the "was hit" flash, hpRatio: 0..1 (cracks appear when low), look: where the eyes aim (-1..1)
     */
    function boss(ctx, o) {
        const { x, y, frame: t = 0, flash = 0, hpRatio = 1, scale = 1, lookX = 0, lookY = 0.4 } = o;
        const form = ((o.form | 0) % 7 + 7) % 7;
        const st = STYLES[form];
        const breathe = 1 + Math.sin(t * 0.07) * 0.03;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale * breathe, scale * breathe);
        aura(ctx, st, t, form);
        ctx.save();
        PARTS[form](ctx, st, t);
        ctx.restore();
        // body
        const g = ctx.createRadialGradient(-8, -11, 2, 0, 0, 36);
        g.addColorStop(0, mixc(st.main, st.dark, 0.55));
        g.addColorStop(0.6, st.dark);
        g.addColorStop(1, dark(st.dark, 0.4));
        ctx.save();
        ctx.shadowColor = flash > 0 ? "#fff" : st.glow;
        ctx.shadowBlur = flash > 0 ? 30 : 16;
        bodyPath(ctx, form);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = flash > 0 ? "#fff" : st.main;
        ctx.stroke();
        ctx.restore();
        // armor lines
        ctx.strokeStyle = rgba(st.main, 0.3);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 21, 0.5, Math.PI - 0.5);
        ctx.moveTo(-20, 10);
        ctx.quadraticCurveTo(0, 22, 20, 10);
        ctx.stroke();
        // eyes (angular slits that follow the player a little)
        const lx = Math.max(-1, Math.min(1, lookX)) * 2,
            ly = Math.max(-1, Math.min(1, lookY)) * 1.5;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.shadowColor = st.glow;
        ctx.shadowBlur = 12;
        for (const s of [-1, 1]) {
            ctx.save();
            ctx.scale(s, 1);
            const eg = ctx.createLinearGradient(4, -8, 19, 3);
            eg.addColorStop(0, st.accent);
            eg.addColorStop(1, st.main);
            ctx.fillStyle = eg;
            ctx.beginPath();
            ctx.moveTo(4, -1);
            ctx.lineTo(18, -8);
            ctx.lineTo(19, -2);
            ctx.lineTo(8, 4);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
        ctx.restore();
        ctx.fillStyle = "rgba(10,0,10,.85)";
        for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.ellipse(s * (11.5 + lx), -2.5 + ly, 1.5, 3.4, s * 0.3, 0, TAU);
            ctx.fill();
        }
        // forehead gem (and a zigzag mouth for the angry forms)
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = st.accent;
        ctx.shadowColor = st.glow;
        ctx.shadowBlur = 10 + Math.sin(t * 0.1) * 3;
        ctx.beginPath();
        ctx.moveTo(0, -20);
        ctx.lineTo(4, -14);
        ctx.lineTo(0, -8);
        ctx.lineTo(-4, -14);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (form === 0 || form === 3 || form === 6) {
            ctx.strokeStyle = rgba(st.accent, 0.75);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(-12, 13);
            for (let i = 1; i <= 8; i++) ctx.lineTo(-12 + i * 3, 13 + (i % 2 ? 3.5 : 0));
            ctx.stroke();
        }
        // cracks when it is nearly dead
        if (hpRatio < 0.3) {
            ctx.strokeStyle = rgba(st.accent, 0.35 + 0.35 * Math.abs(Math.sin(t * 0.2)));
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(-18, -16);
            ctx.lineTo(-9, -6);
            ctx.lineTo(-14, 4);
            ctx.lineTo(-4, 14);
            ctx.moveTo(16, -18);
            ctx.lineTo(8, -8);
            ctx.lineTo(15, 2);
            ctx.stroke();
        }
        if (flash > 0) {
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            bodyPath(ctx, form);
            ctx.fillStyle = "rgba(255,255,255,.55)";
            ctx.fill();
            ctx.restore();
        }
        ctx.restore();
    }

    /* ---------- minions (3 kinds, chosen from z.kind or a stable number z.ph) ---------- */
    const MINION_COLORS = ["#ffb348", "#c78bff", "#9dea4a"];
    function minion(ctx, z, frame, hpMax) {
        const kind = z.kind !== undefined ? ((z.kind % 3) + 3) % 3 : Math.floor(((z.ph || 0) / 6.2832) * 3) % 3;
        const col = MINION_COLORS[kind];
        const { x, y } = z;
        const t = frame + (z.ph || 0) * 20;
        ctx.save();
        ctx.translate(x, y);
        // soft glow
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const gl = ctx.createRadialGradient(0, 0, 4, 0, 0, 30);
        gl.addColorStop(0, rgba(col, 0.35));
        gl.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = gl;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, TAU);
        ctx.fill();
        ctx.restore();
        ctx.lineWidth = 1.6;
        if (kind === 0) {
            // drone: hex body, spinning rotors, one red eye
            for (const s of [-1, 1]) {
                ctx.save();
                ctx.translate(s * 19, -3);
                ctx.rotate(t * 0.5 * s);
                ctx.strokeStyle = rgba(col, 0.8);
                ctx.beginPath();
                ctx.moveTo(-8, 0);
                ctx.lineTo(8, 0);
                ctx.moveTo(0, -3);
                ctx.lineTo(0, 3);
                ctx.stroke();
                ctx.restore();
                ctx.strokeStyle = rgba(col, 0.35);
                ctx.beginPath();
                ctx.moveTo(s * 11, -2);
                ctx.lineTo(s * 16, -3);
                ctx.stroke();
            }
            const g = ctx.createRadialGradient(-4, -5, 1, 0, 0, 16);
            g.addColorStop(0, light(col, 0.4));
            g.addColorStop(1, dark(col, 0.55));
            ngon(ctx, 6, 15, Math.PI / 6);
            ctx.fillStyle = g;
            ctx.fill();
            ctx.strokeStyle = col;
            ctx.stroke();
            ctx.fillStyle = "#2a1004";
            ctx.beginPath();
            ctx.arc(0, 0, 6.5, 0, TAU);
            ctx.fill();
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = "#ff3b3b";
            ctx.shadowColor = "#ff3b3b";
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.arc(0, 0, 3 + Math.sin(t * 0.2) * 0.6, 0, TAU);
            ctx.fill();
            ctx.restore();
        } else if (kind === 1) {
            // wing fighter: arrowhead pointing at the player, engine flame behind
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            const fl = 7 + Math.sin(t * 0.6) * 3;
            const fg = ctx.createLinearGradient(0, -12, 0, -12 - fl - 8);
            fg.addColorStop(0, "rgba(255,230,160,.95)");
            fg.addColorStop(1, rgba(col, 0));
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.moveTo(-4, -12);
            ctx.lineTo(0, -12 - fl - 8);
            ctx.lineTo(4, -12);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            const g = ctx.createLinearGradient(0, -14, 0, 20);
            g.addColorStop(0, dark(col, 0.5));
            g.addColorStop(1, light(col, 0.25));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(0, 20);
            ctx.lineTo(9, 2);
            ctx.lineTo(20, -9);
            ctx.lineTo(10, -12);
            ctx.lineTo(0, -6);
            ctx.lineTo(-10, -12);
            ctx.lineTo(-20, -9);
            ctx.lineTo(-9, 2);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = col;
            ctx.stroke();
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = "#fff0ff";
            ctx.shadowColor = col;
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.ellipse(0, 3, 2.6, 5, 0, 0, TAU);
            ctx.fill();
            ctx.restore();
        } else {
            // orb eye: a sphere with a tilted ring and little satellites
            const g = ctx.createRadialGradient(-4, -5, 1, 0, 0, 14);
            g.addColorStop(0, light(col, 0.55));
            g.addColorStop(0.55, col);
            g.addColorStop(1, dark(col, 0.6));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, 13, 0, TAU);
            ctx.fill();
            ctx.fillStyle = "#fffbe8";
            ctx.beginPath();
            ctx.ellipse(0, 0, 8, 6, 0, 0, TAU);
            ctx.fill();
            ctx.fillStyle = "#14230a";
            ctx.beginPath();
            ctx.ellipse(Math.sin(t * 0.05) * 2, 0, 2, 5.2, 0, 0, TAU);
            ctx.fill();
            ctx.save();
            ctx.rotate(-0.4);
            ctx.scale(1, 0.32);
            ctx.strokeStyle = rgba(col, 0.9);
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.arc(0, 0, 22, 0, TAU);
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = "#fff";
            for (let i = 0; i < 3; i++) {
                const a = t * 0.07 + (i * TAU) / 3;
                ctx.beginPath();
                ctx.arc(Math.cos(a) * 21, Math.sin(a) * 21 * 0.32 - 3, 2, 0, TAU);
                ctx.fill();
            }
        }
        // segmented hp pips above the minion
        const n = Math.max(1, hpMax | 0),
            pw = 5,
            gap = 2,
            total = n * pw + (n - 1) * gap;
        for (let i = 0; i < n; i++) {
            ctx.fillStyle = i < z.hp ? "#ffffff" : "rgba(255,255,255,.18)";
            ctx.fillRect(-total / 2 + i * (pw + gap), -32, pw, 3);
        }
        ctx.restore();
    }

    /* ---------- player ship ---------- */
    function player(ctx, o) {
        const { x, y, color, frame: t = 0, hitR = 3, alpha = 1 } = o;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        // engine flames
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const fl = 8 + Math.sin(t * 0.7) * 3 + (rnd(t) - 0.5) * 2;
        for (const s of [-1, 1]) {
            const fg = ctx.createLinearGradient(0, 8, 0, 8 + fl);
            fg.addColorStop(0, "rgba(255,255,255,.95)");
            fg.addColorStop(0.4, rgba(color, 0.8));
            fg.addColorStop(1, rgba(color, 0));
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.moveTo(s * 5 - 2.4, 8);
            ctx.lineTo(s * 5, 8 + fl);
            ctx.lineTo(s * 5 + 2.4, 8);
            ctx.closePath();
            ctx.fill();
        }
        const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
        halo.addColorStop(0, rgba(color, 0.32));
        halo.addColorStop(1, rgba(color, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, 28, 0, TAU);
        ctx.fill();
        ctx.restore();
        // wings + hull
        const hull = ctx.createLinearGradient(-14, -14, 14, 12);
        hull.addColorStop(0, "#ffffff");
        hull.addColorStop(0.3, color);
        hull.addColorStop(1, dark(color, 0.7));
        ctx.fillStyle = hull;
        ctx.beginPath();
        ctx.moveTo(0, -17);
        ctx.lineTo(4.5, -5);
        ctx.lineTo(15, 7);
        ctx.lineTo(16, 12);
        ctx.lineTo(7, 9);
        ctx.lineTo(0, 12);
        ctx.lineTo(-7, 9);
        ctx.lineTo(-16, 12);
        ctx.lineTo(-15, 7);
        ctx.lineTo(-4.5, -5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = rgba(light(color, 0.6), 0.9);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.strokeStyle = "rgba(10,20,40,.45)";
        ctx.beginPath();
        ctx.moveTo(0, -12);
        ctx.lineTo(0, 9);
        ctx.moveTo(-11, 8);
        ctx.lineTo(-4, 0);
        ctx.moveTo(11, 8);
        ctx.lineTo(4, 0);
        ctx.stroke();
        // cockpit
        const cg = ctx.createLinearGradient(0, -8, 0, 3);
        cg.addColorStop(0, "#ffffff");
        cg.addColorStop(1, "#6fd2ff");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(0, -3, 2.6, 5.4, 0, 0, TAU);
        ctx.fill();
        // hit box: the only part that can be hit
        ctx.strokeStyle = "rgba(255,255,255,.7)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, hitR + 1, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1, hitR * 0.5), 0, TAU);
        ctx.fill();
        ctx.restore();
    }

    /* ---------- shields, hp bar, buttons ---------- */
    function barrier(ctx, x, y, R, frame) {
        ctx.save();
        ctx.translate(x, y);
        const pulse = 0.5 + 0.5 * Math.sin(frame / 8);
        const g = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R);
        g.addColorStop(0, "rgba(143,245,224,0)");
        g.addColorStop(1, "rgba(143,245,224," + (0.16 + 0.08 * pulse) + ")");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = "lighter";
        ctx.shadowColor = "#8ff5e0";
        ctx.shadowBlur = 12;
        ctx.strokeStyle = "rgba(143,245,224," + (0.55 + 0.3 * pulse) + ")";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, TAU);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(230,255,250,.75)";
        for (let i = 0; i < 6; i++) {
            const a = frame * 0.02 + (i * TAU) / 6;
            ctx.beginPath();
            ctx.arc(0, 0, R + 5, a, a + 0.5);
            ctx.stroke();
            ctx.fillStyle = "#e6fffa";
            ctx.beginPath();
            ctx.arc(Math.cos(a) * R, Math.sin(a) * R, 2.2, 0, TAU);
            ctx.fill();
        }
        ctx.restore();
    }
    function bossBar(ctx, o) {
        const { x, y, w, h, ratio, form = 0, barrier: bar = false, frame = 0 } = o;
        const st = style(form);
        ctx.save();
        rr(ctx, x - 1, y - 1, w + 2, h + 2, (h + 2) / 2);
        ctx.fillStyle = "#080b18";
        ctx.fill();
        ctx.strokeStyle = "#2c3558";
        ctx.lineWidth = 1;
        ctx.stroke();
        const fw = Math.max(0, Math.min(1, ratio)) * w;
        if (fw > 0) {
            rr(ctx, x, y, w, h, h / 2);
            ctx.clip();
            const c = bar ? "#6b7a99" : st.main;
            const g = ctx.createLinearGradient(0, y, 0, y + h);
            g.addColorStop(0, light(c, 0.35));
            g.addColorStop(0.5, c);
            g.addColorStop(1, dark(c, 0.4));
            ctx.fillStyle = g;
            ctx.fillRect(x, y, fw, h);
            const sx = x + ((frame * 3) % (w + 80)) - 40;
            const sh = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
            sh.addColorStop(0, "rgba(255,255,255,0)");
            sh.addColorStop(0.5, "rgba(255,255,255,.35)");
            sh.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = sh;
            ctx.fillRect(x, y, fw, h);
        }
        ctx.restore();
        ctx.fillStyle = "rgba(8,11,24,.7)";
        for (const k of [0.25, 0.5, 0.75]) ctx.fillRect(x + w * k - 0.5, y, 1, h);
    }
    function button(ctx, x, y, w, h, label, color, o = {}) {
        const { size = 13, frame = 0, active = false } = o;
        ctx.save();
        rr(ctx, x, y, w, h, Math.min(10, h / 2));
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, rgba(color, active ? 0.5 : 0.2));
        g.addColorStop(1, rgba(color, active ? 0.28 : 0.07));
        ctx.fillStyle = g;
        ctx.fill();
        ctx.shadowColor = color;
        ctx.shadowBlur = active ? 14 + Math.sin(frame * 0.1) * 4 : 6;
        ctx.strokeStyle = rgba(color, active ? 1 : 0.7);
        ctx.lineWidth = active ? 2 : 1.5;
        ctx.stroke();
        ctx.restore();
        glowText(ctx, label, x + w / 2, y + h / 2 + size * 0.36, size, { fill: active ? "#fff" : light(color, 0.55) });
    }

    /* ---------- title screen (the ranking and the buttons are drawn by script.js on top of this) ---------- */
    function title(ctx, o) {
        const { W, CX, frame: t } = o;
        const form = Math.floor(t / 420) % 4;
        const st = style(form);
        backdrop(ctx, W, 640, t, form);
        const ey = 290;
        // orbiting bullets: the back half goes behind the boss, the front half in front of it
        const orbit = (front) => {
            for (let i = 0; i < 16; i++) {
                const a = t * 0.014 * (i % 2 ? 1 : -1) + (i * TAU) / 16;
                const sn = Math.sin(a);
                if (front ? sn < 0 : sn >= 0) continue;
                const rad = 88 + (i % 3) * 8;
                bullet(ctx, CX + Math.cos(a) * rad, ey + sn * rad * 0.34, i % 2 ? 4.5 : 3.5, i % 2 ? "#ff4f86" : "#8ff5e0", i % 2 === 0);
            }
        };
        orbit(false);
        boss(ctx, { x: CX, y: ey + Math.sin(t * 0.03) * 4, form, frame: t, scale: 1.0, lookX: Math.sin(t * 0.02), lookY: 0.3 });
        orbit(true);
        // title text
        glowText(ctx, "まだ避けてるの？今の時代は", CX, 364, 16, { fill: "#c3cdf5", spacing: 1.5, glow: "#5a6cc8", blur: 8 });
        const glitch = t % 200 < 5;
        const main = "ABSORB";
        if (glitch) {
            glowText(ctx, main, CX - 4, 426, 56, { fill: "rgba(0,255,255,.7)", spacing: 6 });
            glowText(ctx, main, CX + 4, 426, 56, { fill: "rgba(255,0,80,.7)", spacing: 6 });
        }
        ctx.save();
        const tg = ctx.createLinearGradient(0, 390, 0, 436);
        tg.addColorStop(0, "#fff4dc");
        tg.addColorStop(0.5, "#ff9a52");
        tg.addColorStop(1, "#ff2e63");
        glowText(ctx, main, CX, 426, 56, { fill: tg, stroke: "#2a0612", strokeW: 8, glow: st.glow, blur: 22, spacing: 6 });
        ctx.restore();
        const sub = "吸って、撃ち返せ。";
        glowText(ctx, sub, CX, 449, 14, { fill: "#8f9ad0", spacing: 1 });
        ctx.strokeStyle = "rgba(143,154,208,.35)";
        ctx.lineWidth = 1;
        for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(CX + s * 150, 445);
            ctx.lineTo(CX + s * 214, 445);
            ctx.stroke();
        }
        // start prompt (a pill that breathes)
        const pw = 330,
            ph = 38,
            px = CX - pw / 2,
            py = 468;
        const pulse = 0.5 + 0.5 * Math.sin(t * 0.08);
        ctx.save();
        rr(ctx, px, py, pw, ph, ph / 2);
        const pg = ctx.createLinearGradient(px, 0, px + pw, 0);
        pg.addColorStop(0, rgba("#ff2e63", 0.28 + 0.14 * pulse));
        pg.addColorStop(1, rgba("#ff9a52", 0.28 + 0.14 * pulse));
        ctx.fillStyle = pg;
        ctx.fill();
        ctx.shadowColor = "#ff5a7a";
        ctx.shadowBlur = 10 + pulse * 12;
        ctx.strokeStyle = rgba("#ff8a9c", 0.85);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        glowText(ctx, "▶  タップ / クリック / Enter でスタート", CX, py + 25, 17, { fill: "#fff" });
    }

    return { backdrop, bullet, shot, boss, minion, player, barrier, bossBar, button, title, glowText, rr, rgba, light, dark, style };
})();
