"use strict";
/* ============================================================================
 *  coop.js - ふたりで協力（ふたりでボス討伐）
 *
 *  /play のモード選択の「ふたりで協力」から開く画面。index.html の #coop を表示するだけで、
 *  ゲーム本体(script.js)とは独立して動く（ボスの計算はサーバー server/coop.js、通信は WebSocket /coop-ws）。
 *
 *    Coop.open(code?)  画面を開いて通信を始める（code があればその部屋に参加）
 *    Coop.close()      画面を閉じて通信を切る（閉じたとき window に "coop:close" が飛ぶ）
 *    Coop.isOpen()     開いている間は true（script.js はこの間キー入力を受けない）
 *
 *  招待リンク: /play?coop=1&room=XXXX を開くと、自動でこの画面が開いて部屋に参加する。
 *  （昔のリンク /coop?room=XXXX はサーバーがここへ転送する）
 * ========================================================================== */
(() => {
    const root = document.getElementById("coop");
    if (!root) return;
    const $ = (id) => document.getElementById("coop-" + id);
    const canvas = $("canvas"), ctx = canvas.getContext("2d");
    const lobby = $("lobby"), statusEl = $("status");
    const roomInput = $("roomCode"), inviteRow = $("inviteRow");
    const createBtn = $("create"), joinBtn = $("join"), startBtn = $("start"), shareBtn = $("share");

    const keys = new Set();
    let opened = false;
    let ws = null, room = null, seat = -1, target = null, joinCode = "";
    let errorTimer = 0, reconnectTimer = 0, reconnectDelay = 1000, manuallyClosed = false;
    let pingTimer = 0, inputTimer = 0, rafId = 0;

    const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
    const playerName = () => $("name").value.trim() || "プレイヤー";
    const joinRoom = (code) => send({ t: "join", code: String(code).toUpperCase(), name: playerName() });
    const inviteUrl = (code) => `${location.origin}/play?coop=1&room=${code}`;

    /* ---------- 通信 ---------- */
    function connect() {
        const proto = location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${location.host}/coop-ws`);
        ws.onopen = () => {
            reconnectDelay = 1000;
            statusEl.textContent = "通信しました";
            clearTimeout(errorTimer);
            const code = (room && room.code) || joinCode;
            if (code) joinRoom(code);
        };
        ws.onmessage = (e) => {
            let m;
            try { m = JSON.parse(e.data); } catch { return; }
            if (m.t === "joined") {
                seat = m.seat;
                room = m.state;
                roomInput.value = room.code;
                history.replaceState(null, "", `/play?coop=1&room=${room.code}`);
                inviteRow.classList.remove("coop-hide");
                createBtn.disabled = true;
                joinBtn.disabled = true;
                renderLobby();
            }
            if (m.t === "state") { room = m.s; renderLobby(); }
            if (m.t === "error") {
                statusEl.textContent = m.message;
                clearTimeout(errorTimer);
                errorTimer = setTimeout(() => (statusEl.textContent = ""), 4000);
            }
        };
        ws.onclose = () => {
            if (manuallyClosed) return;
            statusEl.textContent = "通信が切れました。再接続しています…";
            clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(connect, reconnectDelay);
            reconnectDelay = Math.min(reconnectDelay * 2, 15000);
        };
    }

    /* ---------- ボタン ---------- */
    createBtn.onclick = () => send({ t: "create", name: playerName() });
    joinBtn.onclick = () => joinRoom(roomInput.value.trim());
    startBtn.onclick = () => send({ t: room && room.phase === "lobby" ? "start" : "again" });
    $("back").onclick = () => close();
    shareBtn.onclick = async () => {
        const ended = room && ["clear", "over"].includes(room.phase);
        const url = ended ? `${location.origin}/play` : inviteUrl((room && room.code) || roomInput.value);
        const names = ((room && room.players) || []).filter(Boolean).map((p) => p.name).join(" & ");
        const data = ended
            ? { title: "ふたりでボス討伐", text: room.phase === "clear" ? `${names} でボス撃破！ 次はあなたも友達と挑戦しよう。` : `${names} でボスに挑戦！ 次は一緒に倒そう。`, url }
            : { title: "ふたりでボス討伐", text: "協力ボス戦に参加して！ ふたりで倒そう。", url };
        try {
            if (navigator.share) await navigator.share(data);
            else { await navigator.clipboard.writeText(url); statusEl.textContent = "招待リンクをコピーしました！"; }
        } catch (_) {
            try { await navigator.clipboard.writeText(url); statusEl.textContent = "招待リンクをコピーしました！"; }
            catch { statusEl.textContent = url; }
        }
    };

    /* ---------- 入力（開いている間だけ） ---------- */
    const MOVE_KEYS = ["arrowup", "arrowdown", "arrowleft", "arrowright", " "];
    document.addEventListener("keydown", (e) => {
        if (!opened) return;
        if (e.key === "Escape" && !(room && room.phase === "play")) {
            e.stopPropagation(); // script.js (window) に Esc を渡さない
            close();
            return;
        }
        if (e.target && e.target.tagName === "INPUT") return; // 名前・部屋コードの入力中は移動キーにしない
        const k = e.key.toLowerCase();
        if (MOVE_KEYS.includes(k)) e.preventDefault();
        keys.add(k);
    });
    document.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
    function point(e) {
        const r = canvas.getBoundingClientRect();
        return { x: ((e.clientX - r.left) * 960) / r.width, y: ((e.clientY - r.top) * 540) / r.height };
    }
    canvas.addEventListener("pointerdown", (e) => { target = point(e); canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => { if (e.buttons) target = point(e); });
    canvas.addEventListener("pointerup", () => { target = null; });

    function inputTick() {
        if (!room || room.phase !== "play") return;
        let x = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
        let y = (keys.has("s") || keys.has("arrowdown") ? 1 : 0) - (keys.has("w") || keys.has("arrowup") ? 1 : 0);
        if (target) {
            const me = room.players[seat];
            if (me) {
                const dx = target.x - me.x, dy = target.y - me.y, d = Math.hypot(dx, dy);
                if (d > 12) { x = dx / d; y = dy / d; } else x = y = 0;
            }
        }
        const n = Math.hypot(x, y) || 1;
        send({ t: "input", x: x / n, y: y / n });
    }

    /* ---------- ロビー表示 ---------- */
    function renderLobby() {
        const p = room.players || [], full = p.every(Boolean);
        if (room.phase === "play") { lobby.hidden = true; return; }
        lobby.hidden = false;
        if (room.phase === "lobby") {
            $("panelTitle").textContent = full ? "チーム結成！" : "友達を招待しよう";
            $("panelText").textContent = full ? "ふたりそろった！ 出撃してボスを倒そう。" : `部屋コード ${room.code} を友達に送ってね。`;
            statusEl.textContent = p.map((x, i) => (x ? `${i + 1}P ${x.name} 参加中` : `${i + 1}P 友達を待っています…`)).join("　 /　 ");
            startBtn.disabled = !(full && seat === 0);
            startBtn.textContent = "出撃";
        } else {
            $("panelTitle").textContent = room.phase === "clear" ? "撃破成功！" : "再挑戦しよう";
            $("panelText").textContent = `${room.message}　ボスのHP ${Math.max(0, room.hp)}/${room.maxHp}`;
            statusEl.textContent = "ふたりの戦果をスクリーンショットで投稿しよう！";
            startBtn.disabled = seat !== 0 || !full;
            startBtn.textContent = "もう一度";
            shareBtn.textContent = "結果をSNSに投稿";
        }
        inviteRow.classList.remove("coop-hide");
    }

    /* ---------- 描画 ---------- */
    function draw() {
        if (!opened) return;
        ctx.clearRect(0, 0, 960, 540);
        const g = ctx.createLinearGradient(0, 0, 0, 540);
        g.addColorStop(0, "#121c34");
        g.addColorStop(1, "#090d19");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 960, 540);
        for (let i = 0; i < 60; i++) {
            const x = (i * 167 + Math.floor(((room && room.tick) || 0) * 0.15)) % 960, y = (i * 79) % 540;
            ctx.fillStyle = "#c6e5ff44";
            ctx.fillRect(x, y, 2, 2);
        }
        if (!room) {
            ctx.fillStyle = "#fff"; ctx.font = "26px system-ui"; ctx.textAlign = "center";
            ctx.fillText("友達を呼んで、ふたりで挑もう", 480, 275);
            rafId = requestAnimationFrame(draw);
            return;
        }
        const hp = Math.max(0, room.hp);
        ctx.fillStyle = "#26314a"; ctx.fillRect(170, 24, 620, 14);
        ctx.fillStyle = "#fb5574"; ctx.fillRect(170, 24, (620 * hp) / room.maxHp, 14);
        ctx.fillStyle = "#fff"; ctx.font = "13px system-ui"; ctx.textAlign = "center";
        ctx.fillText(`BOSS ${hp} / ${room.maxHp}`, 480, 19);
        const bx = (room.boss && room.boss.x) || 480;
        ctx.save(); ctx.translate(bx, 95); ctx.fillStyle = "#f35172"; ctx.beginPath();
        ctx.moveTo(0, -40); ctx.lineTo(48, 0); ctx.lineTo(34, 36); ctx.lineTo(-34, 36); ctx.lineTo(-48, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillRect(-16, -3, 9, 7); ctx.fillRect(7, -3, 9, 7); ctx.restore();
        for (const b of room.bullets || []) { ctx.fillStyle = "#a9f4ff"; ctx.fillRect(b[0] - 2, b[1] - 8, 4, 12); }
        for (const b of room.enemyShots || []) { ctx.fillStyle = "#ffb348"; ctx.beginPath(); ctx.arc(b[0], b[1], 8, 0, Math.PI * 2); ctx.fill(); }
        (room.players || []).forEach((p, i) => {
            if (!p) return;
            ctx.globalAlpha = p.alive ? (p.inv % 8 < 4 ? 0.5 : 1) : 0.32;
            ctx.fillStyle = i ? "#ba8cff" : "#4fe6ec";
            ctx.beginPath(); ctx.moveTo(p.x, p.y - 16); ctx.lineTo(p.x - 13, p.y + 12); ctx.lineTo(p.x, p.y + 6); ctx.lineTo(p.x + 13, p.y + 12); ctx.closePath(); ctx.fill();
            ctx.globalAlpha = 1; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "13px system-ui";
            ctx.fillText(`${i + 1}P ${p.name}　${"♥".repeat(Math.max(0, p.hp))}`, p.x, p.y + 30);
        });
        if (room.message) { ctx.fillStyle = "#fff"; ctx.font = "bold 22px system-ui"; ctx.textAlign = "center"; ctx.fillText(room.message, 480, 500); }
        rafId = requestAnimationFrame(draw);
    }

    /* ---------- 開く / 閉じる ---------- */
    function resetScreen() {
        room = null; seat = -1; target = null; keys.clear();
        lobby.hidden = false;
        createBtn.disabled = false;
        joinBtn.disabled = false;
        startBtn.disabled = true;
        shareBtn.textContent = "招待リンクを共有";
        inviteRow.classList.add("coop-hide");
        statusEl.textContent = "";
        $("panelTitle").textContent = "友達とチームを作ろう";
        $("panelText").textContent = "部屋を作ってリンクを共有。ふたりそろったら出撃！";
    }

    function open(code) {
        if (opened) return;
        opened = true;
        manuallyClosed = false;
        joinCode = code ? String(code).toUpperCase() : "";
        resetScreen();
        if (joinCode) roomInput.value = joinCode;
        root.hidden = false;
        connect();
        // 開いたままのロビーを、リバースプロキシに「無通信」と思わせない（サーバーが ping に答える）
        pingTimer = setInterval(() => send({ t: "ping" }), 20000);
        inputTimer = setInterval(inputTick, 50);
        rafId = requestAnimationFrame(draw);
    }

    function close() {
        if (!opened) return;
        opened = false;
        manuallyClosed = true;
        clearInterval(pingTimer); clearInterval(inputTimer);
        clearTimeout(reconnectTimer); clearTimeout(errorTimer);
        cancelAnimationFrame(rafId);
        if (ws) { try { ws.close(); } catch (_) {} ws = null; }
        root.hidden = true;
        if (/[?&]coop=/.test(location.search) || /[?&]room=/.test(location.search)) history.replaceState(null, "", "/play");
        window.dispatchEvent(new Event("coop:close"));
    }

    window.Coop = { open, close, isOpen: () => opened };

    // 招待リンクから来たら、そのまま開いて部屋に参加する
    const params = new URLSearchParams(location.search);
    if (params.get("coop") || params.get("room")) open(params.get("room") || "");
})();
