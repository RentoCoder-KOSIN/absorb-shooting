"use strict";
// ふたりで協力: 部屋と通信だけを受け持つ（戦闘のルールは coop-sim.js）。
// 計算は 60 回/秒の固定間隔、画面への送信は 30 回/秒（2 step に 1 回）。
const { WebSocketServer } = require("ws");
const { randomInt } = require("node:crypto");
const Sim = require("./coop-sim.js");

const rooms = new Map();
const STEP_MS = 1000 / 60;
const SEND_EVERY = 2; // steps
const MSG_LIMIT = 120; // 1 接続あたり 1 秒に受け付ける件数
const code = () => Array.from({ length: 6 }, () => "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[randomInt(36)]).join("");

function attach(server) {
    const wss = new WebSocketServer({
        noServer: true,
        maxPayload: 2048,
        perMessageDeflate: false, // 小さなメッセージを毎回圧縮すると、遅れが増えるだけ
        verifyClient: ({ origin, req }) => {
            if (!origin) return true;
            try { return new URL(origin).host === req.headers.host; } catch (_) { return false; }
        },
    });
    server.on("upgrade", (req, socket, head) => {
        if (new URL(req.url, "http://localhost").pathname !== "/coop-ws") return;
        socket.setNoDelay(true); // 小さなメッセージをまとめて待たない
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    });
    const send = (ws, data) => { if (ws && ws.readyState === 1) ws.send(typeof data === "string" ? data : JSON.stringify(data)); };
    const broadcast = (r) => {
        const msg = JSON.stringify({ t: "state", s: Sim.snapshot(r) }); // 1 回だけ作って全員に送る
        r.players.forEach((p) => p && send(p.ws, msg));
    };

    // 固定間隔のループ: タイマーが遅れても、遅れた分だけ step を重ねて、ゲームの速さを一定に保つ
    let last = Date.now(), acc = 0;
    setInterval(() => {
        const now = Date.now();
        acc += now - last;
        last = now;
        let n = 0;
        while (acc >= STEP_MS && n < 5) {
            acc -= STEP_MS;
            n++;
            for (const r of rooms.values()) {
                if (r.phase !== "play") continue;
                const changed = Sim.step(r);
                if (changed || r.tick % SEND_EVERY === 0) broadcast(r);
            }
        }
        if (n === 5) acc = 0; // 大きく遅れたときは追いつかず、あきらめる
    }, 8).unref();

    wss.on("connection", (ws) => {
        let room = null, seat = -1, windowAt = Date.now(), count = 0;
        ws.on("message", (raw) => {
            if (Date.now() - windowAt >= 1000) { windowAt = Date.now(); count = 0; }
            if (++count > MSG_LIMIT) return ws.close(1008);
            let m; try { m = JSON.parse(raw); } catch (_) { return; }
            if (!m || typeof m.t !== "string") return;
            if (m.t === "ping") {
                send(ws, { t: "pong", c: typeof m.c === "number" ? m.c : 0 }); // 画面側が往復の時間(ms)をはかる
            } else if (m.t === "create") {
                if (room) return;
                if (rooms.size >= 100) for (const [key, old] of rooms) if (Date.now() - old.updatedAt > 3600000) rooms.delete(key);
                if (rooms.size >= 100) return send(ws, { t: "error", message: "部屋が混み合っています。少し待ってから試してください" });
                let id; do { id = code(); } while (rooms.has(id));
                room = Sim.newRoom(id); rooms.set(id, room); seat = 0;
                room.players[seat] = Sim.newPlayer(ws, String(m.name || "プレイヤー1").slice(0, 12), seat);
                send(ws, { t: "joined", seat, state: Sim.snapshot(room) }); broadcast(room);
            } else if (m.t === "join" && !room) {
                const r = rooms.get(String(m.code || "").toUpperCase());
                if (!r || r.phase === "play") return send(ws, { t: "error", message: "部屋が見つからないか、挑戦が始まっています" });
                seat = r.players.findIndex((p) => !p); if (seat < 0) return send(ws, { t: "error", message: "この部屋は満員です" });
                room = r; room.players[seat] = Sim.newPlayer(ws, String(m.name || "プレイヤー2").slice(0, 12), seat);
                send(ws, { t: "joined", seat, state: Sim.snapshot(room) }); broadcast(room);
            } else if (room && m.t === "input") {
                if (typeof m.x !== "number" || typeof m.y !== "number" || !isFinite(m.x) || !isFinite(m.y)) return;
                const p = room.players[seat]; if (!p) return;
                // x, y = 移動の向き(-1..1)  px, py = 画面が手元で動かした自機の位置（あれば、こちらを使う）  a = 吸収ボタン  r = 放出ボタン
                const inp = { x: Math.max(-1, Math.min(1, m.x)), y: Math.max(-1, Math.min(1, m.y)), a: !!m.a, r: !!m.r };
                if (typeof m.px === "number" && typeof m.py === "number" && isFinite(m.px) && isFinite(m.py)) {
                    inp.tx = Math.max(20, Math.min(Sim.W - 20, m.px));
                    inp.ty = Math.max(130, Math.min(Sim.H - 24, m.py));
                }
                p.input = inp;
            } else if (room && seat === 0 && m.t === "start" && room.phase === "lobby") { if (Sim.start(room)) broadcast(room); }
            else if (room && seat === 0 && m.t === "again" && ["clear", "over"].includes(room.phase)) { if (Sim.start(room)) broadcast(room); }
        });
        ws.on("close", () => {
            if (room && room.players[seat]?.ws === ws) { room.players[seat] = null; room.phase = "lobby"; room.message = "接続が切れました。招待リンクから再参加できます"; broadcast(room); }
        });
    });
    return wss;
}
module.exports = { attach };
