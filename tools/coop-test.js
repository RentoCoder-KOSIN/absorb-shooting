#!/usr/bin/env node
"use strict";
/* tools/coop-test.js - ふたりで協力の戦闘ルール(server/coop-sim.js)を、通信なしで動かして確認する
 *   node tools/coop-test.js            ... ルールの確認 + Botでの通しプレイ
 *   node tools/coop-test.js --runs 20  ... Botの通しプレイの回数（既定 8）
 */
const Sim = require("../server/coop-sim.js");
const { T } = Sim;
let failed = false;
const ok = (name, cond) => { console.log((cond ? "OK   " : "FAIL ") + name); if (!cond) failed = true; };
const args = process.argv.slice(2);
const RUNS = args.includes("--runs") ? Number(args[args.indexOf("--runs") + 1]) : 8;

// 乱数を固定して、毎回同じ結果にする
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function room(seed = 1) {
    const r = Sim.newRoom("TEST01", rng(seed));
    r.players[0] = Sim.newPlayer(null, "A", 0);
    r.players[1] = Sim.newPlayer(null, "B", 1);
    Sim.start(r);
    return r;
}
const quiet = (r) => { r.bullets = []; r.shots = []; r.patT = -1e9; r.minions.forEach((z) => (z.cd = 1e9)); };
const run = (r, n) => { for (let i = 0; i < n && r.phase === "play"; i++) Sim.step(r); };

/* ---- 吸収 ---- */
{
    const r = room(); quiet(r);
    const p = r.players[0]; p.x = 300; p.y = 400; p.inv = 0; p.stock = 0;
    r.bullets.push({ id: 900, x: 300, y: 380, vx: 0, vy: 0, r: 5, soft: true });
    p.input.a = true; run(r, 1);
    ok("absorb: a soft bullet near an absorbing player becomes stock", p.stock === 1 && r.bullets.length === 0 && p.hp === T.playerHp);
    quiet(r); p.input.a = false; p.stock = 0;
    r.bullets.push({ id: 901, x: p.x, y: p.y, vx: 0, vy: 0, r: 5, soft: true });
    run(r, 1);
    ok("absorb: not pressing the button -> the soft bullet hurts", p.hp === T.playerHp - 1 && p.stock === 0);
    quiet(r); p.input.a = true; p.inv = 0; const hp0 = p.hp;
    r.bullets.push({ id: 902, x: p.x, y: p.y, vx: 0, vy: 0, r: 8, soft: false });
    run(r, 1);
    ok("absorb: a hard bullet is never absorbed", p.hp === hp0 - 1 && p.stock === 0);
    quiet(r); p.inv = 0; p.stock = T.maxStock; p.input.r = false; const hp1 = p.hp;
    r.bullets.push({ id: 903, x: p.x, y: p.y, vx: 0, vy: 0, r: 5, soft: true });
    run(r, 1);
    ok("absorb: with a full stock a soft bullet hurts", p.hp === hp1 - 1 && p.stock === T.maxStock);
    ok("absorb: after a hit the player is invincible for a while", p.inv > 0);
}
/* ---- 吸収ゲージ ---- */
{
    const r = room(); quiet(r);
    const p = r.players[0]; p.input.a = true;
    const e0 = p.energy; run(r, 10);
    ok("energy: drains while absorbing", p.energy < e0 && p.absorbing);
    run(r, Math.ceil(T.energyMax / T.energyDrain) + 5);
    ok("energy: empty -> locked, cannot absorb", p.locked && !p.absorbing);
    p.input.a = false; run(r, Math.ceil((T.energyMax * T.energyUnlock) / T.energyRecharge) + 5);
    p.input.a = true; run(r, 1);
    ok("energy: after recharging to 1/3 it can absorb again", !p.locked && p.absorbing);
}
/* ---- 放出・雑魚・バリア ---- */
{
    const r = room(); quiet(r);
    const p = r.players[0]; p.stock = 30; p.x = 480; p.y = 450;
    ok("wave 1: 3 minions and the barrier is up", r.minions.length === 3 && r.barrier === true);
    p.input.r = true; run(r, 6);
    ok("release: shots appear and the stock goes down", r.shots.length > 0 && p.stock < 30);
    const bossHp = r.hp; r.minions.forEach((z) => (z.hp = 99)); r.shots = []; r.minions = []; r.barrier = true;
    r.shots.push({ id: 950, x: r.bossX, y: 100, vx: 0, vy: -1, mul: 1 }); run(r, 2);
    ok("barrier: a shot that reaches the boss does no damage", r.hp === bossHp);
    quiet(r); r.barrier = false; r.barrierT = 300; p.input.r = false;
    r.shots.push({ id: 951, x: r.bossX, y: 100, vx: 0, vy: -1, mul: 1 }); run(r, 2);
    ok("barrier open: the same shot hurts the boss", r.hp === bossHp - T.shotDmg);
}
{
    const r = room(); quiet(r);
    r.minions.forEach((z) => (z.hp = 1));
    r.minions.forEach((z, i) => r.shots.push({ id: 960 + i, x: z.x, y: z.y, vx: 0, vy: 0, mul: 1 }));
    run(r, 2);
    ok("barrier: killing every minion opens it", r.minions.length === 0 && r.barrier === false && r.barrierT > 0);
    r.barrierT = 1; run(r, 2);
    ok("barrier: when the time runs out, the next wave comes (4 minions, barrier back)", r.wave === 2 && r.minions.length === 4 && r.barrier === true);
}
/* ---- 奥義 ---- */
{
    const r = room(); quiet(r);
    const p = r.players[1]; p.stock = T.maxStock; p.input.r = true; p.x = 600; p.y = 450;
    run(r, 1);
    ok("ultimate: a full stock is fired all at once, the stock is 0, every minion is dead", r.shots.length === T.maxStock && p.stock === 0 && r.minions.every((z) => z.hp <= 0));
    const total = r.shots.reduce((a, q) => a + q.mul * T.shotDmg, 0);
    const base = T.maxStock * T.shotDmg, hi = Math.max(base * T.ultMinMul, Math.min(base * T.ultMul, r.maxHp * T.ultMaxRatio));
    ok("ultimate: total damage = " + total.toFixed(0) + " (plain " + base + " x1.2..1.5, capped by the boss HP, min x1.2 is kept)", total >= base * T.ultMinMul - 1e-6 && Math.abs(total - hi) < 1e-6);
    ok("ultimate: it does not kill the boss in one hit", total < r.maxHp);
}
/* ---- 救助・終了 ---- */
{
    const r = room(); quiet(r);
    const a = r.players[0], b = r.players[1];
    b.hp = 0; b.alive = false; b.downAt = r.tick; b.x = 500; b.y = 450; a.x = 600; a.y = 450;
    run(r, 3);
    ok("rescue: far from the ally -> still down", !b.alive);
    a.x = 520; run(r, 2);
    ok("rescue: close to the ally -> back up with 1 HP and invincibility", b.alive && b.hp === 1 && b.inv > 0);
    b.hp = 0; b.alive = false; b.downAt = r.tick; a.x = 100; a.y = 450;
    run(r, T.downSteps + 5);
    ok("rescue: too late (12 s) -> lost for good", b.lost && !b.alive);
    a.hp = 0; a.alive = false; a.downAt = r.tick; run(r, 2);
    ok("game over: nobody is standing", r.phase === "over");
}
{
    const r = room(); quiet(r); r.barrier = false; r.barrierT = 1e6; r.hp = 1;
    r.shots.push({ id: 970, x: r.bossX, y: 100, vx: 0, vy: -1, mul: 1 }); run(r, 2);
    ok("clear: the boss HP 0 ends the fight", r.phase === "clear");
}
/* ---- 画面に送る形 ---- */
{
    const r = room(); run(r, 120);
    const s = Sim.snapshot(r), json = JSON.stringify(s);
    ok("snapshot: has what the client draws (players with stock / energy, minions, bullets with ids, boss barrier)", s.players[0].stock >= 0 && "en" in s.players[0] && s.minions.length > 0 && s.boss.barrier === true && r.bullets.every((b) => Number.isInteger(b.id)));
    ok("snapshot: small (" + json.length + " bytes after 2 s)", json.length < 6000);
}

/* ---- Botの通しプレイ ---- */
// bot: 吸える弾へ寄って吸い、吸えない弾（と、吸えない状態の水色の弾）から逃げる。
//   放出は「雑魚が出ていてストック6以上」「バリアが消えていてストックがある」「満タン(奥義)」のとき。skill 0 = 何もしない
function botInput(r, p, skill) {
    if (skill === 0) return { x: 0, y: 0, a: false, r: false };
    const canAbsorb = !p.locked && p.energy > 8 && p.stock < T.maxStock;
    const dirs = [[0, 0]];
    for (let i = 0; i < 12; i++) dirs.push([Math.cos((i / 12) * 6.283), Math.sin((i / 12) * 6.283)]);
    let best = dirs[0], bs = -Infinity;
    for (const [dx, dy] of dirs) {
        const nx = Math.max(20, Math.min(Sim.W - 20, p.x + dx * T.speed * 14)), ny = Math.max(130, Math.min(Sim.H - 24, p.y + dy * T.speed * 14));
        let s = 0;
        for (const b of r.bullets) {
            for (const f of [4, 10, 18]) {
                const bx = b.x + b.vx * f, by = b.y + b.vy * f, d = Math.hypot(bx - nx, by - ny);
                if (b.soft && canAbsorb) { if (f === 10 && d < 120) s += (120 - d) * 0.02; } // 吸える弾には寄る
                else if (d < b.r + 26) s -= 60 + (b.r + 26 - d) * 3; // 吸えない弾（と、吸えない状態の弾）は避ける
            }
        }
        s -= Math.abs(nx - 480) * 0.004 + Math.abs(ny - 430) * 0.01 - (ny < 130 ? 1 : 0); // 下の方・真ん中あたりにいる
        if (s > bs) { bs = s; best = [dx, dy]; }
    }
    const near = r.bullets.some((b) => b.soft && Math.hypot(b.x - p.x, b.y - p.y) < T.absRadius + 70);
    const rel = p.stock >= T.maxStock || (!r.barrier && p.stock > 0) || (r.barrier && r.minions.length > 0 && p.stock >= 6);
    return { x: best[0], y: best[1], a: canAbsorb && near, r: rel };
}
function playOut(seed, skill) {
    const r = room(seed);
    let steps = 0;
    while (r.phase === "play" && steps < 60 * 60 * 6) {
        r.players.forEach((p) => (p.input = botInput(r, p, skill)));
        Sim.step(r); steps++;
    }
    return { phase: r.phase, sec: steps / 60, hp: r.hp, wave: r.wave, stock: r.players.map((p) => p.stock), r };
}
{
    const idle = [1, 2, 3].map((s) => playOut(s, 0));
    ok("idle players (no input) lose: " + idle.map((x) => x.phase + "@" + x.sec.toFixed(0) + "s").join(", "), idle.every((x) => x.phase === "over"));
    const res = Array.from({ length: RUNS }, (_, i) => playOut(i + 10, 1));
    const clears = res.filter((x) => x.phase === "clear");
    const secs = clears.map((x) => x.sec).sort((a, b) => a - b);
    console.log("     bots (absorb + dodge): " + res.map((x) => x.phase[0] + ":" + x.sec.toFixed(0) + "s/w" + x.wave).join("  "));
    ok("bots that dodge and absorb can clear it (" + clears.length + "/" + RUNS + ")", clears.length >= Math.ceil(RUNS / 2));
    if (secs.length) {
        const med = secs[(secs.length / 2) | 0];
        console.log("     clear time: " + secs[0].toFixed(0) + "s .. " + secs[secs.length - 1].toFixed(0) + "s (median " + med.toFixed(0) + "s)");
        ok("a clear takes between 40 s and 4 min (median " + med.toFixed(0) + " s)", med >= 40 && med <= 240);
    }
}
console.log(failed ? "FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
