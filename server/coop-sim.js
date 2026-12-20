"use strict";
/* ============================================================================
 *  coop-sim.js - ふたりで協力の戦闘ルール（通信なし・計算だけ）。server/coop.js が使う。
 *
 *  /play と同じ「吸収システム」で戦う:
 *    - 自機は弾を撃てない。吸収ボタンを押している間、水色の弾（soft）が近づくと吸収されてストックになる。
 *    - 放出ボタンでストックを撃ち返す（雑魚・ボスへ追尾）。満タンで放出すると奥義（全弾いっぺん・雑魚も全滅）。
 *    - ボスはバリアで守られている。雑魚を全滅させるとバリアが一定時間消え、その間だけボスにダメージが入る。
 *    - 吸収ゲージ: 吸収ボタンを押している間は減り、押していないと溜まる。空になると 1/3 まで戻るまで使えない。
 *    - ふたりそれぞれがストック・ゲージを持つ。倒れた仲間には近づくと救助できる。
 *
 *  1 step = 1/60 秒（/play の 1 フレームと同じ）。数値は /play の config.js (ABSORB_*) に合わせてある。
 *  座標は 960 x 540。画面に送る形は snapshot() にまとめてある。
 * ========================================================================== */
const W = 960, H = 540;

// ---- 調整値 ----
const T = {
    maxHp: 220, // ボスの体力（ふたりで撃つ）
    speed: 3.6, // 自機の速さ (px / step)
    catchUp: 1.4, // 画面が送ってきた位置へ、サーバーが追いかける速さの上限（speed の何倍か）
    playerHp: 3,
    hitR: 3, // 自機の当たり判定の半径
    invHurt: 90, // 被弾後の無敵
    invStart: 120,
    invRescue: 180,
    rescueDist: 44,
    downSteps: 720, // 倒れてから救助できる時間（12秒）
    bossY: 90,
    bossHalfW: 42,
    bossHalfH: 24,
    barrierR: 56,
    // 吸収システム（config.js の ABSORB_*）
    absRadius: 30,
    maxStock: 60,
    startStock: 15,
    relInterval: 3,
    relPer: 2,
    shotDmg: 2,
    shotSpeed: 12,
    shotTurn: 0.14,
    barrierOpen: 480,
    minionHp: 4,
    minionMax: 6,
    ultMul: 1.5,
    ultMaxRatio: 0.6,
    ultMinMul: 1.2,
    energyMax: 120,
    energyDrain: 0.6,
    energyRecharge: 0.5,
    energyUnlock: 1 / 3,
};

const rnd = (r, a, b) => a + r.rand() * (b - a);

function newPlayer(ws, name, seat) {
    return {
        ws, name, x: seat ? 700 : 260, y: 440, hp: T.playerHp, inv: 0, alive: true, lost: false, downAt: 0,
        stock: T.startStock, energy: T.energyMax, locked: false, absorbing: false, wasFull: false,
        input: { x: 0, y: 0, a: false, r: false },
    };
}
function newRoom(code, rand = Math.random) {
    return {
        code, rand, phase: "lobby", tick: 0, hp: T.maxHp, maxHp: T.maxHp, bossX: W / 2, barrier: true, barrierT: 0, wave: 0,
        minions: [], bullets: [], shots: [], players: [null, null], message: "", ult: 0, patIdx: 0, patT: 0, nextId: 1, updatedAt: Date.now(),
    };
}

function start(r) {
    if (r.players.some((p) => !p)) return false;
    Object.assign(r, { phase: "play", tick: 0, hp: r.maxHp, bullets: [], shots: [], minions: [], wave: 0, patIdx: 0, patT: 0, ult: 0, nextId: 1 });
    r.players.forEach((p, i) => {
        Object.assign(p, {
            x: i ? 700 : 260, y: 440, hp: T.playerHp, inv: T.invStart, alive: true, lost: false, downAt: 0,
            stock: T.startStock, energy: T.energyMax, locked: false, absorbing: false, wasFull: false,
            input: { x: 0, y: 0, a: false, r: false },
        });
    });
    spawnWave(r);
    return true;
}

function spawnWave(r) {
    r.wave++;
    const n = Math.min(T.minionMax, 2 + r.wave);
    r.barrier = true;
    r.minions = [];
    for (let i = 0; i < n; i++) {
        const bx = 60 + ((W - 120) * (i + 0.5)) / n, by = rnd(r, 170, 240);
        r.minions.push({ id: r.nextId++, bx, by, x: bx, y: by, hp: T.minionHp, cd: rnd(r, 30, 90), ph: rnd(r, 0, 6.28) });
    }
    r.message = r.wave === 1 ? "吸収 → 放出！ 雑魚を倒してバリアを壊せ" : "第" + r.wave + "波：雑魚を倒してバリアを壊せ";
    r.msgT = 180;
}

const alive = (r) => r.players.filter((p) => p && p.alive);
function aimAngle(r, x, y) {
    let best = null, bd = Infinity;
    for (const p of alive(r)) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = p; }
    }
    return best ? Math.atan2(best.y - y, best.x - x) : Math.PI / 2;
}
function shoot(r, soft, x, y, ang, sp) {
    r.bullets.push({ id: r.nextId++, x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: soft ? 5 : 8, soft });
}

// 奥義: 1 発ごとのダメージ倍率。全弾の合計が「ボス最大HP x ultMaxRatio」を超えないようにする（ただし ultMinMul は保つ）
function ultMul(n, maxHp) {
    const base = Math.max(1, n) * T.shotDmg;
    const total = Math.max(base * T.ultMinMul, Math.min(base * T.ultMul, maxHp * T.ultMaxRatio));
    return total / base;
}
function fireUltimate(r, p, seat) {
    const n = p.stock, mul = ultMul(n, r.maxHp);
    p.stock = 0;
    p.wasFull = false;
    for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) - 0.5 : 0;
        r.shots.push({ id: r.nextId++, x: p.x + t * 30, y: p.y - 12, vx: t * 8 + rnd(r, -0.4, 0.4), vy: -6 - rnd(r, 0, 4), mul, ult: true });
    }
    for (const z of r.minions) z.hp = 0;
    r.ult = 30;
    r.message = (seat + 1) + "P の奥義！";
    r.msgT = 90;
}

function updatePlayer(r, p, seat) {
    p.inv = Math.max(0, p.inv - 1);
    if (!p.alive) { p.absorbing = false; return; }
    const inp = p.input;
    if (typeof inp.tx === "number") {
        // 画面側が自分の機体を手元で動かして、その位置(tx, ty)を送ってくる。サーバーはそこへ向かって動く（速さの上限つき: ワープ防止）
        const dx = inp.tx - p.x, dy = inp.ty - p.y, d = Math.hypot(dx, dy);
        if (d > 0) {
            const m = Math.min(d, T.speed * T.catchUp);
            p.x += (dx / d) * m;
            p.y += (dy / d) * m;
        }
    } else {
        const n = Math.hypot(inp.x, inp.y) || 1;
        const k = Math.min(1, Math.hypot(inp.x, inp.y)); // 斜めでも速くならない / ゆっくり倒せばゆっくり動く
        p.x = Math.max(20, Math.min(W - 20, p.x + (inp.x / n) * k * T.speed));
        p.y = Math.max(130, Math.min(H - 24, p.y + (inp.y / n) * k * T.speed));
    }
    // 吸収ゲージ
    if (p.locked && p.energy >= T.energyMax * T.energyUnlock) p.locked = false;
    p.absorbing = !!inp.a && !p.locked && p.energy > 0;
    if (p.absorbing) {
        p.energy -= T.energyDrain;
        if (p.energy <= 0) { p.energy = 0; p.locked = true; }
    } else p.energy = Math.min(T.energyMax, p.energy + T.energyRecharge);
    // 放出
    const full = p.stock >= T.maxStock;
    if (full && !p.wasFull) { r.message = (seat + 1) + "P 奥義 READY！"; r.msgT = 120; }
    p.wasFull = full;
    if (inp.r && full) fireUltimate(r, p, seat);
    else if (inp.r && p.stock > 0 && r.tick % T.relInterval === 0) {
        const kk = Math.min(T.relPer, p.stock);
        p.stock -= kk;
        for (let i = 0; i < kk; i++) r.shots.push({ id: r.nextId++, x: p.x + (i ? 9 : -9), y: p.y - 12, vx: rnd(r, -1.5, 1.5), vy: -9, mul: 1 });
    }
}

function updateShots(r) {
    r.shots = r.shots.filter((q) => {
        let tg = { x: r.bossX, y: T.bossY }, bd = Infinity;
        for (const z of r.minions) {
            const d = Math.hypot(z.x - q.x, z.y - q.y);
            if (d < bd) { bd = d; tg = z; }
        }
        const want = Math.atan2(tg.y - q.y, tg.x - q.x);
        let ca = Math.atan2(q.vy, q.vx);
        const da = ((want - ca + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        ca += Math.max(-T.shotTurn, Math.min(T.shotTurn, da));
        const v = Math.min(T.shotSpeed, Math.hypot(q.vx, q.vy) + 0.5);
        q.vx = Math.cos(ca) * v;
        q.vy = Math.sin(ca) * v;
        q.x += q.vx;
        q.y += q.vy;
        for (const z of r.minions) if (Math.hypot(z.x - q.x, z.y - q.y) < 22) { z.hp--; return false; }
        if (Math.abs(q.x - r.bossX) < T.bossHalfW && Math.abs(q.y - T.bossY) < T.bossHalfH) {
            if (!r.barrier) r.hp -= T.shotDmg * (q.mul || 1); // バリア中は弾かれる
            return false;
        }
        return q.y > -30 && q.y < H + 30 && q.x > -30 && q.x < W + 30;
    });
}

function updateMinions(r) {
    for (const z of r.minions) {
        z.x = z.bx + Math.sin(r.tick / 50 + z.ph) * 50;
        z.y = z.by + Math.cos(r.tick / 70 + z.ph) * 18;
        if (--z.cd <= 0) {
            z.cd = rnd(r, 80, 130);
            const a = aimAngle(r, z.x, z.y);
            const hard = r.rand() < 0.25; // 真ん中の 1 発だけ吸えない弾になることがある
            for (let i = -1; i <= 1; i++) shoot(r, !(hard && i === 0), z.x, z.y, a + i * 0.2, 2.8);
        }
    }
    const before = r.minions.length;
    r.minions = r.minions.filter((z) => z.hp > 0);
    if (r.barrier && before > 0 && r.minions.length === 0) {
        r.barrier = false;
        r.barrierT = T.barrierOpen;
        r.message = "バリア解除！ 溜めた弾でボスを撃て";
        r.msgT = 200;
    } else if (!r.barrier && --r.barrierT <= 0) spawnWave(r);
}

// ボスの攻撃。体力が減るほど間隔が短くなる
function bossAttack(r) {
    const x = r.bossX, y = T.bossY + 30;
    const a = aimAngle(r, x, y);
    switch (r.patIdx % 4) {
        case 0: // 扇（吸える弾）
            for (let i = -2; i <= 2; i++) shoot(r, true, x, y, a + i * 0.25, 3.0);
            break;
        case 1: { // 輪（吸えない弾）
            const o = r.tick * 0.05;
            for (let i = 0; i < 14; i++) shoot(r, false, x, y, o + (i / 14) * Math.PI * 2, 2.2);
            break;
        }
        case 2: // 雨（吸える弾が多め、吸えない弾も混ざる）
            for (let i = 0; i < 10; i++) {
                const hard = i % 4 === 3;
                const bx = rnd(r, 30, W - 30);
                r.bullets.push({ id: r.nextId++, x: bx, y: 0, vx: 0, vy: rnd(r, 2.0, 3.2), r: hard ? 8 : 5, soft: !hard });
            }
            break;
        default: // ねらい撃ち（吸えない弾）をふたりそれぞれに
            for (const p of alive(r)) {
                const pa = Math.atan2(p.y - y, p.x - x);
                for (let i = -1; i <= 1; i++) shoot(r, false, x, y, pa + i * 0.12, 3.4);
            }
    }
    r.patIdx++;
}

function updateBullets(r) {
    r.bullets = r.bullets.filter((b) => {
        b.x += b.vx;
        b.y += b.vy;
        r.players.forEach((p, seat) => {
            if (b.dead || !p || !p.alive) return;
            const d = Math.hypot(b.x - p.x, b.y - p.y);
            if (b.soft && p.absorbing && p.stock < T.maxStock && d < T.absRadius) { p.stock++; b.dead = true; return; }
            if (p.inv <= 0 && d < b.r + T.hitR) {
                p.hp--;
                p.inv = T.invHurt;
                b.dead = true;
                if (p.hp <= 0) {
                    p.alive = false;
                    p.downAt = r.tick;
                    p.absorbing = false;
                    r.message = (seat + 1) + "P がピンチ！ 近づいて助けよう";
                    r.msgT = 150;
                }
            }
        });
        return !b.dead && b.x > -20 && b.x < W + 20 && b.y > -20 && b.y < H + 20;
    });
}

function updateRescue(r) {
    for (const p of r.players) {
        if (!p || p.alive || p.lost) continue;
        if (r.tick - p.downAt > T.downSteps) { p.lost = true; continue; }
        for (const ally of r.players)
            if (ally && ally !== p && ally.alive && Math.hypot(p.x - ally.x, p.y - ally.y) < T.rescueDist) {
                p.alive = true; p.hp = 1; p.inv = T.invRescue; p.energy = T.energyMax; p.locked = false;
                r.message = "救助成功！"; r.msgT = 120;
                break;
            }
    }
}

// 1 step 進める。戻り値: フェーズが変わったら true
function step(r) {
    if (r.phase !== "play") return false;
    r.updatedAt = Date.now();
    r.tick++;
    r.bossX = W / 2 + Math.sin(r.tick / 150) * 300;
    r.players.forEach((p, seat) => p && updatePlayer(r, p, seat));
    updateShots(r);
    updateMinions(r);
    r.patT++;
    const interval = 110 - 40 * (1 - Math.max(0, r.hp) / r.maxHp);
    if (r.patT >= interval) { r.patT = 0; bossAttack(r); }
    updateBullets(r);
    updateRescue(r);
    if (r.ult > 0) r.ult--;
    if (r.msgT > 0 && --r.msgT === 0) r.message = "";
    if (r.hp <= 0) { r.phase = "clear"; r.message = "ふたりで撃破！"; return true; }
    if (r.players.every((p) => !p || !p.alive)) { r.phase = "over"; r.message = "ふたりとも倒れた…"; return true; }
    return false;
}

const i1 = (v) => Math.round(v);
// 画面に送る形。座標は整数に丸めて小さくする（毎秒30回送るため）。id は画面側の補間用
function snapshot(r) {
    return {
        code: r.code, phase: r.phase, hp: Math.ceil(r.hp), maxHp: r.maxHp, tick: r.tick, message: r.message || "", wave: r.wave, ult: r.ult,
        boss: { x: i1(r.bossX), y: T.bossY, barrier: r.barrier, open: r.barrier ? 0 : Math.max(0, r.barrierT) },
        players: r.players.map((p) => p ? {
            name: p.name, x: i1(p.x), y: i1(p.y), hp: p.hp, inv: p.inv, alive: p.alive, lost: p.lost,
            stock: p.stock, en: i1(p.energy), lock: p.locked, abs: p.absorbing, down: p.alive ? 0 : Math.max(0, T.downSteps - (r.tick - p.downAt)),
        } : null),
        bullets: r.bullets.map((b) => [b.id, i1(b.x), i1(b.y), b.r, b.soft ? 1 : 0]),
        shots: r.shots.map((q) => [q.id, i1(q.x), i1(q.y), q.ult ? 1 : 0]),
        minions: r.minions.map((z) => [z.id, i1(z.x), i1(z.y), z.hp]),
    };
}

module.exports = { W, H, T, newRoom, newPlayer, start, step, snapshot, ultMul };
