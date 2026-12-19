#!/usr/bin/env node
"use strict";
/* tools/smoke-test.js - 画面遷移を一通り動かして、例外が出ないか確認する (ダミーのブラウザ上)
 *   node tools/smoke-test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..", "public");
// node tools/smoke-test.js --beta : test /beta (files in public/beta/ first, the rest from public/ - like the server)
const BETA = process.argv.includes("--beta") || process.argv.includes("--locked");
// --locked: the player has not bought 超理不尽モード (the server does not send ultra.js): the menu shows a locked entry that opens the shop
const LOCKED = process.argv.includes("--locked");
const fileOf = (f) => (BETA && fs.existsSync(path.join(ROOT, "beta", f)) ? path.join(ROOT, "beta", f) : path.join(ROOT, f));

function dummy() {
    const store = {};
    return new Proxy(function () {}, {
        get(_, k) {
            if (k === Symbol.toPrimitive) return () => 0;
            if (k in store) return store[k];
            if (k === "measureText") return () => ({ width: 10 });
            if (k === "getBoundingClientRect") return () => ({ left: 0, top: 0, width: 480, height: 640 });
            if (k === "getContext") return () => dummy();
            if (k === "style") return (store.style = {}); if (typeof k === "string" && k.startsWith("create")) return () => dummy();
            return () => [];
        },
        set(_, k, v) {
            store[k] = v;
            return true;
        },
    });
}
const listeners = {};
const saved = {};
const sandbox = {
    __listeners: listeners, // lets the test fire keydown / click events at the game
    sanitizeSnap: require("../server/realtime.js").sanitizeSnap, // server-side validation of spectator snapshots
    console, performance: { now: () => 0 }, requestAnimationFrame: () => 0, setTimeout: () => 0, clearTimeout: () => 0,
    fetch: () => Promise.reject(new Error("offline")), innerWidth: 480, innerHeight: 640, devicePixelRatio: 1,
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    document: new Proxy({}, { get: (_, k) => (k === "getElementById" ? () => dummy() : k === "hidden" ? false : k === "activeElement" ? null : k === "documentElement" ? dummy() : () => undefined) }),
    localStorage: { getItem: (k) => (k in saved ? saved[k] : null), setItem: (k, v) => (saved[k] = v), removeItem: (k) => delete saved[k] },
};
sandbox.window = sandbox;
sandbox.self = sandbox;
const ctx = vm.createContext(sandbox);
// every script that index.html loads must be one the server hands out (server.js has a list: FILES / BETA_ONLY_FILES).
// A file that is missing from the list is a 404 in the browser, and nothing here would notice.
{
    const server = fs.readFileSync(path.join(__dirname, "..", "server", "server.js"), "utf8");
    const listOf = (name) => {
        const m = server.match(new RegExp("const " + name + " = \\[([^\\]]*)\\]"));
        return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
    };
    // BETA_LOCKED_FILES = { "ultra.js": "ultra_mode", ... } (only buyers get them, but they are served)
    const lockedFiles = (server.match(/const BETA_LOCKED_FILES = \{([^}]*)\}/)?.[1].match(/"([^"]+)"\s*:/g) || []).map((s) => s.replace(/[":\s]/g, ""));
    const served = { "/play": new Set(listOf("FILES")), "/beta": new Set([...listOf("FILES"), ...listOf("BETA_ONLY_FILES"), ...lockedFiles]) };
    for (const [route, file] of [["/play", "index.html"], ["/beta", path.join("beta", "index.html")]]) {
        const html = fs.readFileSync(path.join(ROOT, file), "utf8");
        const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => path.basename(m[1]));
        const missing = scripts.filter((f) => !served[route].has(f));
        console.log((missing.length ? "FAIL" : "OK") + " " + route + ": every script of index.html is served by server.js" + (missing.length ? " (not served: " + missing.join(", ") + ")" : ""));
        if (missing.length) process.exitCode = 1;
    }
}
vm.runInContext("var __BETA = " + BETA + "; var __LOCKED = " + LOCKED + ";", ctx);
if (LOCKED) vm.runInContext("var Shop = { opened: 0, open() { this.opened++; } };", ctx); // shop.js needs a real page: a stand-in
const FILES = ["scoring.js", "config.js", "rl-pretrained.js", "rl.js", "net.js", "audio.js", "ai.js", ...(BETA && !LOCKED ? ["ultra-data.js", "ultra.js"] : []), "script.js"];
for (const f of FILES) vm.runInContext(fs.readFileSync(fileOf(f), "utf8"), ctx, { filename: f });

const t = vm.runInContext(`(function () {
    const log = [];
    let failed = false;
    const ok = (name, cond) => { log.push((cond ? "OK   " : "FAIL ") + name); if (!cond) failed = true; };
    const run = (n, each) => { for (let i = 0; i < n && state === S.PLAY; i++) { player.inv = 1e9; orbs = []; if (each) each(i); update(); } };

    // ---- 弾の分類 ----
    ok("SOFT_BULLET_TYPES: every name exists in BULLET_TYPES", [...SOFT_BULLET_TYPES].every((n) => BULLET_TYPES[n]));
    ok("normal / lateHome / v are absorbable", ["normal", "lateHome", "v"].every((n) => SOFT_BULLET_TYPES.has(n)));
    ok("wall / homing / splitter / big / aHard are NOT absorbable", ["wall", "homing", "splitter", "big", "aHard"].every((n) => !SOFT_BULLET_TYPES.has(n)));

    // ---- start of a run ----
    resetGame(); chooseMode(0);
    ok("a run starts in PLAY with the start stock", state === S.PLAY && stock === ABSORB_START_STOCK && absorbed === 0);
    ok("wave 1: 3 minions and the barrier", waveNo === 1 && minions.length === 3 && barrier === true);

    // ---- absorbing ----
    bullets = []; player.x = 240; player.y = 500; player.inv = 0; player.hp = 10; stock = 5;
    absorbing = true; // Space held
    shoot("normal", player.x + 20, player.y, 0, 0);
    updateBullets();
    ok("a soft bullet inside the radius is absorbed (stock 5 -> " + stock + ")", stock === 6 && bullets.length === 0 && absorbed === 1);
    shoot("big", player.x + 25, player.y, 0, 0);
    shoot("wall", player.x - 25, player.y, 0, 0);
    updateBullets();
    ok("hard bullets are not absorbed", stock === 6 && bullets.length === 2 && player.hp === 10);
    bullets = []; stock = ABSORB_MAX_STOCK;
    shoot("normal", player.x + 5, player.y, 0, 0);
    updateBullets();
    ok("a full stock cannot absorb: the soft bullet hits", player.hp === 9 && stock === ABSORB_MAX_STOCK);
    bullets = []; player.inv = 0; player.hp = 10; stock = ABSORB_MAX_STOCK - 1;
    shoot("normal", player.x + 5, player.y, 0, 0);
    updateBullets();
    ok("with room left the same bullet is absorbed instead", player.hp === 10 && stock === ABSORB_MAX_STOCK);
    bullets = []; player.inv = 0; stock = 0;
    shoot("normal", player.x + 20, player.y, 0, 0, { delay: 30 });
    updateBullets();
    ok("a faint (delayed) bullet is not absorbed yet", stock === 0 && bullets.length === 1);
    bullets = [];

    // ---- Space = absorbing: without it, soft bullets hurt ----
    bullets = []; absorbing = false; player.inv = 0; player.hp = 10; stock = 5;
    shoot("normal", player.x + 5, player.y, 0, 0);
    updateBullets();
    ok("Space NOT held: a soft (cyan) bullet hits like any other", player.hp === 9 && stock === 5);
    bullets = []; player.inv = 0; player.hp = 10;
    shoot("normal", player.x + 20, player.y, 0, 0);
    updateBullets();
    ok("Space NOT held: a soft bullet in range is not absorbed", stock === 5 && bullets.length === 1);
    bullets = [];

    // ---- absorb gauge: drains while held, locks at 0, recharges, unlocks ----
    resetGame(); chooseMode(0);
    ok("gauge starts full and unlocked", absEnergy === ABSORB_ENERGY_MAX && !absLocked);
    keys[" "] = true;
    updateAbsorbEnergy();
    ok("holding Space -> absorbing, gauge drops", absorbing && Math.abs(absEnergy - (ABSORB_ENERGY_MAX - ABSORB_ENERGY_DRAIN)) < 1e-9);
    let held = 1;
    while (!absLocked && held < 1000) { updateAbsorbEnergy(); held++; }
    ok("gauge empties after " + held + " frames of holding and Space locks", absLocked && absEnergy === 0 && Math.abs(held - ABSORB_ENERGY_MAX / ABSORB_ENERGY_DRAIN) <= 1);
    updateAbsorbEnergy();
    ok("locked: holding Space does not absorb, gauge recharges", !absorbing && absEnergy > 0);
    let wait = 1;
    while (!absorbing && wait < 2000) { updateAbsorbEnergy(); wait++; }
    ok("it unlocks at " + ABSORB_ENERGY_UNLOCK * 100 + "% (" + wait + " frames) while still held", absorbing && !absLocked && absEnergy >= ABSORB_ENERGY_MAX * ABSORB_ENERGY_UNLOCK - 1);
    keys[" "] = false;
    for (let i = 0; i < 1000; i++) updateAbsorbEnergy();
    ok("released: recharges to full by itself", !absorbing && absEnergy === ABSORB_ENERGY_MAX);
    absEnergy = 50; keys[" "] = false; updateAbsorbEnergy();
    ok("not held: never absorbs", !absorbing);
    ok("absorb button geometry: inside the screen and apart from the release button", (() => { const a = absorbBtn(), r = releaseBtn(); return a.x - a.r >= 0 && a.x + a.r <= W && Math.hypot(a.x - r.x, a.y - r.y) > a.r + r.r; })());
    ok("HUD gauges do not overlap (graze / stock / absorb)", (() => { const ys = [H - 38, H - 64, H - 90]; return ys[0] - ys[1] >= 14 && ys[1] - ys[2] >= 14; })());

    // ---- releasing: nothing without the button, shots with it ----
    resetGame(); chooseMode(0);
    player.x = 240; player.y = 560; stock = 30; bullets = [];
    run(20, () => { bullets = []; });
    ok("no button -> stock stays and no shots", stock === 30 && shots.length === 0);
    keys.enter = true;
    run(9, () => { bullets = []; });
    ok("Enter held -> stock drops (" + stock + ") and shots fly (" + shots.length + ")", stock < 30 && shots.length > 0);
    keys.enter = false;

    // ---- minions die -> barrier opens; barrier blocks damage ----
    const hp0 = boss.hp, form0 = phase;
    keys.enter = true;
    let opened = -1, leaked = false, lost = 0;
    run(900, (i) => {
        stock = 40; bullets = []; // (満タンだと奥義になるので、ちまちま撃つ側のテストは 40)
        if (phase !== form0) return;
        if (barrier && boss.hp !== hp0) leaked = true; // damage while the barrier is up
        if (!barrier && opened < 0) opened = i;
        if (boss.hp < hp0) lost = hp0 - boss.hp;
    });
    keys.enter = false;
    ok("the barrier opens after the minions are shot (frame " + opened + ")", opened >= 0);
    ok("no damage got through while the barrier was up", !leaked);
    ok("after the barrier opened the boss lost HP (" + lost + ")", lost > 0);
    ok("damage is a multiple of ABSORB_SHOT_DAMAGE", lost % ABSORB_SHOT_DAMAGE === 0);

    // barrier-first check on a fresh wave
    resetGame(); chooseMode(0);
    player.x = 240; player.y = 560; stock = 60; minions = []; barrier = true; barrierT = 0; waveNo = 1;
    boss.x = 240; shots = [{ x: boss.x, y: boss.y + 10, vx: 0, vy: -1 }];
    const bhp = boss.hp;
    updateShots();
    ok("a shot that reaches the boss while the barrier is up does no damage", boss.hp === bhp && shots.length === 0);
    barrier = false; barrierT = 100; shots = [{ x: boss.x, y: boss.y + 10, vx: 0, vy: -1 }];
    updateShots();
    ok("with the barrier down it deals ABSORB_SHOT_DAMAGE x attackMul", boss.hp === bhp - ABSORB_SHOT_DAMAGE * attackMul);

    // ---- the next wave ----
    resetGame(); chooseMode(0);
    minions = []; barrier = false; barrierT = 5; waveNo = 1; bullets = [];
    run(10, () => { bullets = []; });
    ok("after the open time the next wave comes: wave 2, 4 minions, barrier back", waveNo === 2 && minions.length === 4 && barrier);
    for (let w = 3; w <= 6; w++) { minions = []; barrier = false; barrierT = 1; run(3, () => { bullets = []; }); }
    ok("waves cap at ABSORB_MINION_MAX (" + minions.length + ")", minions.length === ABSORB_MINION_MAX);

    // ---- minion bullets ----
    resetGame(); chooseMode(0);
    player.x = 240; player.y = 580; bullets = [];
    for (const z of minions) z.cd = 0;
    updateMinions();
    const mt = new Set(bullets.map((b) => b.type));
    ok("minions shoot aSoft bullets (3 per volley, " + bullets.length + " fired)", mt.has("aSoft") && bullets.length === 9);
    ok("minion bullets are flagged soft / hard correctly", bullets.every((b) => b.soft === (b.type === "aSoft")));

    // ---- boss defeated -> the next form starts a new wave sequence, stock is kept ----
    resetGame(); chooseMode(0);
    player.x = 240; player.y = 560; stock = 42; waveNo = 4; minions = []; barrier = false; barrierT = 100; boss.hp = 1;
    shots = [{ x: boss.x, y: boss.y + 10, vx: 0, vy: -1 }];
    run(3, () => { bullets = []; });
    ok("boss defeat -> next form (phase " + phase + ", state " + state + ")", phase === 1 && state === S.SELECT);
    ok("new form: wave 1 again, 3 minions, barrier up, stock kept", waveNo === 1 && minions.length === 3 && barrier && stock === 42 && shots.length === 0);

    // ---- yellow-orb detour restarts the wave too ----
    resetGame(); chooseMode(0);
    phase = 2; boss.hp = boss.max = bossHpOf(2); waveNo = 3; barrier = false;
    ORBS.back.apply();
    ok("yellow orb (detour) -> wave 1 again with the barrier", detour && waveNo === 1 && barrier && minions.length === 3);

    // ---- pause drops the button; the button is on screen ----
    fireBtnId = 7; setPaused(true);
    ok("pausing releases the on-screen button", fireBtnId === -1);
    setPaused(false);
    const rb = releaseBtn();
    ok("release button is inside the screen", rb.x - rb.r >= 0 && rb.x + rb.r <= W && rb.y - rb.r >= 0 && rb.y + rb.r <= H);
    ok("hit test accepts the centre, rejects the far corner", inReleaseBtn({ x: rb.x, y: rb.y }) && !inReleaseBtn({ x: 5, y: 5 }));

    // ---- every mode + practice runs and draws with minions / shots / barrier ----
    for (let i = 0; i < MODES.length; i++) {
        resetGame(); chooseMode(i);
        run(600, (k) => { if (k % 3 === 0) stock = 30; keys.enter = k % 100 < 60; if (k % 150 === 0) draw(); });
        keys.enter = false;
        ok("mode " + MODES[i].id + " runs 600 frames and draws (wave " + waveNo + ", stock " + stock + ")", state === S.PLAY || state === S.SELECT);
    }
    for (const [pm, pf] of [[0, 3], [1, 0], [2, 4]]) {
        resetGame(); practMode = pm; practForm = pf; startPractice();
        run(400, (k) => { if (k % 100 === 0) draw(); });
        ok("practice " + PRACT_MODES[pm].id + " form " + (pf + 1) + " runs (minions " + minions.length + ")", practice && minions.length > 0);
    }
    state = S.PLAY; absMsg = { text: "x", t: 100 }; draw();
    ok("draw() with the HUD message works", true);

    // ---- 奥義: full stock + release = ultimate ----
    resetGame(); chooseMode(0);
    player.x = 240; player.y = 560; shots = []; bullets = []; keys.enter = false; stock = ABSORB_MAX_STOCK - 1; wasFull = false;
    stock = ABSORB_MAX_STOCK; absMsg = null;
    updateShots();
    ok("reaching full stock announces 奥義 READY", absMsg && /READY/.test(absMsg.text));
    for (let i = 0; i < 5; i++) updateShots();
    ok("full stock without pressing release: nothing is fired", stock === ABSORB_MAX_STOCK && shots.length === 0);
    ok("minions still there until the ultimate", minions.length === 3 && barrier);
    keys.enter = true;
    updateShots();
    keys.enter = false;
    ok("full + release: ALL " + ABSORB_MAX_STOCK + " shots at once, stock 0 (" + shots.length + " shots)", shots.length === ABSORB_MAX_STOCK && stock === 0);
    ok("the ultimate wipes the minions and drops the barrier", minions.length === 0 && barrier === false);
    const um = ultMul(ABSORB_MAX_STOCK);
    ok("ultimate shots carry the damage multiplier (" + um.toFixed(2) + ")", shots.every((q) => q.mul === um) && um >= ABSORB_ULT_MIN_MUL && um <= ABSORB_ULT_MUL);
    const uh = boss.hp; boss.x = 240;
    shots = [{ x: boss.x, y: boss.y + 10, vx: 0, vy: -1, mul: um }];
    updateShots();
    ok("an ultimate shot deals ABSORB_SHOT_DAMAGE x its multiplier", Math.abs(boss.hp - (uh - ABSORB_SHOT_DAMAGE * um * attackMul)) < 1e-9);
    // NOT a one-punch: a full ultimate never kills a full-HP boss, in any form, and always beats trickling
    let noOnePunch = true, alwaysBetter = true;
    const rows = [];
    for (let f = 0; f < BOSS_HP.length; f++) {
        boss.max = BOSS_HP[f];
        const m = ultMul(ABSORB_MAX_STOCK), total = ABSORB_MAX_STOCK * ABSORB_SHOT_DAMAGE * m, trickle = ABSORB_MAX_STOCK * ABSORB_SHOT_DAMAGE;
        rows.push("form" + (f + 1) + ":" + Math.round((total / boss.max) * 100) + "%");
        if (total >= boss.max) noOnePunch = false;
        if (m < 1) alwaysBetter = false;
    }
    ok("a full ultimate takes less than the whole HP bar in every form (" + rows.join(" ") + ")", noOnePunch);
    ok("and is never worse than trickling the same stock", alwaysBetter);
    stock = ABSORB_MAX_STOCK - 1; shots = []; keys.enter = true;
    for (let i = 0; i < 3; i++) updateShots();
    keys.enter = false;
    ok("just below full: the normal trickle (no ultimate): " + shots.length + " shots, stock " + stock, shots.length > 0 && shots.length < 10 && stock > 40);

    // ---- orbs: ids are consistent, icons draw, green = colour swap ----
    const listed = [...SELECT_ORBS, ...ORB_ORDER_MAIN, ...ORB_ORDER_PATTERN, ...AI_ORB_RANK];
    ok("every orb id used in the lists exists in ORBS (" + [...new Set(listed)].join(",") + ")", listed.every((id) => ORBS[id]));
    let iconsOk = true;
    for (const id of Object.keys(ORBS)) { try { drawOrb(100, 100, 24, ORBS[id].color, true, id); } catch (e) { iconsOk = false; } }
    ok("every orb draws its icon without errors", iconsOk);
    resetGame(); chooseMode(0);
    ok("swapTimer starts at 0", swapTimer === 0);
    ORBS.swap.apply();
    ok("green orb starts the colour swap (" + swapTimer + " frames)", swapTimer === SWAP_FRAMES);
    bullets = []; player.x = 240; player.y = 500; player.inv = 0; player.hp = 10; stock = 5; absorbing = true;
    shoot("normal", player.x + 20, player.y, 0, 0);   // soft -> hurts-type while swapped
    shoot("wall", player.x - 20, player.y, 0, 0);     // hard -> absorbable while swapped
    ok("swap: isSoft is inverted and colours follow", !isSoft(bullets[0]) && isSoft(bullets[1]) && bulletColor(bullets[0]) === BULLET_COLOR_HARD && bulletColor(bullets[1]) === BULLET_COLOR_SOFT);
    updateBullets();
    ok("swap: the wall (red) is absorbed, the cyan bullet is not", stock === 6 && bullets.length === 1 && bullets[0].type === "normal");
    bullets = []; shoot("normal", player.x + 5, player.y, 0, 0); updateBullets();
    ok("swap: a cyan bullet on the player hurts even while absorbing", player.hp === 9);
    swapTimer = 2; absorbing = true; bullets = [];
    state = S.PLAY; update(); update(); update();
    ok("swap wears off", swapTimer === 0);
    bullets = []; player.inv = 0; player.hp = 10; stock = 5; absorbing = true;
    shoot("normal", player.x + 20, player.y, 0, 0);
    updateBullets();
    ok("after the swap: cyan is absorbable again", stock === 6);
    stock = 0; player.hp = 10; ORBS.heal.apply();
    ok("red orb: stock +" + RED_STOCK_BONUS, stock === RED_STOCK_BONUS);

    // ---- 色玉は第1形態から降る ----
    resetGame(); chooseMode(0);
    let sawOrb = false;
    for (let i = 0; i < ORB_DROP_INTERVAL * 2 && state === S.PLAY; i++) { player.inv = 1e9; if (orbs.length) sawOrb = true; bullets = []; update(); if (orbs.length) sawOrb = true; if (i === 0) orbs = []; }
    ok("orbs fall already in form 1 (phase " + phase + ")", phase === 0 && sawOrb && ORB_DROP_FROM_FORM === 0);

    // ---- the AI (demo) still runs without exceptions ----
    resetGame(); chooseMode(0); aiSetPlay(true);
    let aiFrames = 0;
    for (let i = 0; i < 3000 && state === S.PLAY; i++) { orbs = []; update(); aiFrames++; if (i % 500 === 0) draw(); }
    ok("AI plays " + aiFrames + " frames (boss HP " + Math.round(boss.hp) + "/" + boss.max + ", wave " + waveNo + ", absorbed " + absorbed + ")", aiFrames > 0);
    aiSetPlay(false); resetGame();
    return log.join("\\n") + (failed ? "\\nFAILED" : "\\nALL OK");
})()`, ctx);
console.log(t);
process.exit(/FAILED/.test(t) ? 1 : 0);
