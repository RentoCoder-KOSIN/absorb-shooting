"use strict";
// Small authoritative room server for the shareable two-player raid.
const { WebSocketServer } = require("ws");
const { randomInt } = require("node:crypto");

const W = 960, H = 540, rooms = new Map();
const code = () => Array.from({ length: 6 }, () => "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[randomInt(36)]).join("");
const cleanRoom = (r) => ({ code: r.code, phase: r.phase, hp: r.hp, maxHp: r.maxHp, tick: r.tick,
    players: r.players.map((p) => p ? { x: p.x, y: p.y, hp: p.hp, inv: p.inv, alive: p.alive, name: p.name } : null),
    bullets: r.bullets.map((b) => [b.x, b.y, b.r]), enemyShots: r.enemyShots.map((b) => [b.x, b.y]), boss: { x: r.bossX, y: 90 }, message: r.message || "" });
function attach(server) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 2048,
        verifyClient: ({ origin, req }) => {
            if (!origin) return true;
            try { return new URL(origin).host === req.headers.host; } catch (_) { return false; }
        },
    });
    server.on("upgrade", (req, socket, head) => {
        if (new URL(req.url, "http://localhost").pathname !== "/coop-ws") return;
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    });
    const send = (ws, data) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(data)); };
    const broadcast = (r) => { const msg = { t: "state", s: cleanRoom(r) }; r.players.forEach((p) => p && send(p.ws, msg)); };
    function start(r) {
        if (r.players.some((p) => !p)) return;
        r.phase = "play"; r.tick = 0; r.hp = r.maxHp; r.bullets = []; r.enemyShots = []; r.message = "ボスをたおせ！";
        r.players.forEach((p, i) => Object.assign(p, { x: i ? 700 : 260, y: 420, hp: 3, inv: 90, alive: true, input: { x: 0, y: 0 } }));
    }
    function step(r) {
        if (r.phase !== "play") return;
        r.updatedAt = Date.now();
        r.tick++; r.bossX = 480 + Math.sin(r.tick / 80) * 250;
        for (const p of r.players) if (p) {
            p.inv = Math.max(0, p.inv - 1);
            p.x = Math.max(24, Math.min(W - 24, p.x + p.input.x * 4.3));
            p.y = Math.max(150, Math.min(H - 28, p.y + p.input.y * 4.3));
        }
        if (r.tick % 10 === 0) for (const p of r.players) if (p && p.alive) r.bullets.push({ x: p.x, y: p.y - 18 });
        for (const b of r.bullets) b.y -= 12;
        r.bullets = r.bullets.filter((b) => { if (Math.abs(b.x - r.bossX) < 65 && b.y < 120) { r.hp -= 2; return false; } return b.y > 0; });
        if (r.tick % 46 === 0) {
            const targets = r.players.filter((p) => p && p.alive);
            if (targets.length) { const p = targets[(r.tick / 46 | 0) % targets.length]; const dx = p.x - r.bossX, dy = p.y - 112, n = Math.hypot(dx, dy) || 1; r.enemyShots.push({ x: r.bossX, y: 112, vx: dx / n * 3.3, vy: dy / n * 3.3 }); }
        }
        for (const b of r.enemyShots) { b.x += b.vx; b.y += b.vy; }
        r.enemyShots = r.enemyShots.filter((b) => {
            for (const p of r.players) if (p && p.alive && p.inv <= 0 && Math.hypot(p.x - b.x, p.y - b.y) < 19) { p.hp--; p.inv = 80; if (p.hp <= 0) { p.alive = false; p.downAt = r.tick; r.message = "仲間がピンチ！ 近づいて助けよう"; } return false; }
            return b.x > -20 && b.x < W + 20 && b.y < H + 20;
        });
        for (const p of r.players) if (p && !p.alive && r.tick - p.downAt > 360) { p.hp = 0; }
        for (const p of r.players) if (p && !p.alive) for (const ally of r.players) if (ally && ally.alive && Math.hypot(p.x - ally.x, p.y - ally.y) < 44 && r.tick - p.downAt < 360) { p.alive = true; p.hp = 1; p.inv = 120; r.message = "救助成功！"; }
        const wasPlaying = r.phase === "play";
        if (r.hp <= 0) { r.phase = "clear"; r.message = "ふたりで撃破！"; }
        else if (r.players.every((p) => !p || !p.alive) && r.tick > 360) { r.phase = "over"; r.message = "ふたりとも倒れた…"; }
        if (r.tick % 3 === 0 || (wasPlaying && r.phase !== "play")) broadcast(r);
    }
    setInterval(() => { for (const r of rooms.values()) step(r); }, 1000 / 30).unref();
    wss.on("connection", (ws) => {
        let room = null, seat = -1, windowAt = Date.now(), count = 0;
        ws.on("message", (raw) => {
            if (Date.now() - windowAt >= 1000) { windowAt = Date.now(); count = 0; }
            if (++count > 60) return ws.close(1008);
            let m; try { m = JSON.parse(raw); } catch (_) { return; }
            if (!m || typeof m.t !== "string") return;
            if (m.t === "ping") {
                send(ws, { t: "pong" });
            } else if (m.t === "create") {
                if (rooms.size >= 100) for (const [key, old] of rooms) if (Date.now() - old.updatedAt > 3600000) rooms.delete(key);
                if (rooms.size >= 100) return send(ws, { t: "error", message: "部屋が混み合っています。少し待ってから試してください" });
                let id; do { id = code(); } while (rooms.has(id));
                room = { code: id, phase: "lobby", hp: 100, maxHp: 100, tick: 0, bossX: W / 2, bullets: [], enemyShots: [], players: [null, null], updatedAt: Date.now() };
                rooms.set(id, room); seat = 0;
                room.players[seat] = { ws, name: String(m.name || "プレイヤー1").slice(0, 12), x: 260, y: 420, hp: 3, inv: 0, alive: true, input: { x: 0, y: 0 } };
                send(ws, { t: "joined", seat, state: cleanRoom(room) }); broadcast(room);
            } else if (m.t === "join" && !room) {
                const r = rooms.get(String(m.code || "").toUpperCase());
                if (!r || r.phase === "play") return send(ws, { t: "error", message: "部屋が見つからないか、挑戦が始まっています" });
                seat = r.players.findIndex((p) => !p); if (seat < 0) return send(ws, { t: "error", message: "この部屋は満員です" });
                room = r; room.players[seat] = { ws, name: String(m.name || "プレイヤー2").slice(0, 12), x: 700, y: 420, hp: 3, inv: 0, alive: true, input: { x: 0, y: 0 } };
                send(ws, { t: "joined", seat, state: cleanRoom(room) }); broadcast(room);
            } else if (room && m.t === "input") {
                if (typeof m.x !== "number" || typeof m.y !== "number") return;
                const p = room.players[seat]; if (!p) return;
                p.input = { x: Math.max(-1, Math.min(1, m.x)), y: Math.max(-1, Math.min(1, m.y)) };
            } else if (room && seat === 0 && m.t === "start" && room.phase === "lobby") start(room), broadcast(room);
            else if (room && seat === 0 && m.t === "again" && ["clear", "over"].includes(room.phase)) start(room), broadcast(room);
        });
        ws.on("close", () => {
            if (room && room.players[seat]?.ws === ws) { room.players[seat] = null; room.phase = "lobby"; room.message = "接続が切れました。招待リンクから再参加できます"; broadcast(room); }
        });
    });
    return wss;
}
module.exports = { attach };
