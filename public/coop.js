"use strict";
/* ============================================================================
 *  coop.js - ふたりで協力（ふたりでボス討伐）
 *
 *  /play のモード選択の「ふたりで協力」から開く画面。index.html の #coop を表示するだけで、
 *  ゲーム本体(script.js)とは独立して動く。ボスと弾の計算はサーバー（server/coop-sim.js）、通信は WebSocket /coop-ws。
 *
 *    Coop.open(code?)  画面を開いて通信を始める（code があればその部屋に参加）
 *    Coop.close()      画面を閉じて通信を切る（閉じたとき window に "coop:close" が飛ぶ）
 *    Coop.isOpen()     開いている間は true（script.js はこの間キー入力を受けない）
 *
 *  遊び方は /play と同じ吸収システム:
 *    Space（長押し）= 吸収 / Enter（長押し）= 放出（満タンで奥義）/ 移動 = WASD・矢印・ドラッグ
 *    スマホは画面右下の「吸収」「放出」ボタン。
 *
 *  ラグを感じさせない工夫:
 *    - 自分の機体は手元で即座に動かし、その位置をサーバーに送る（サーバーはそこへ追いかける）
 *    - 相手・弾・雑魚は、届いた 2 つの状態の間を補間して描く（毎秒 30 回の更新でも滑らかに見える）
 *    - 画面の右上に、サーバーとの往復時間(ms)を出す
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

    const W = 960, H = 540, SPEED = 3.6, RENDER_DELAY = 60; // ms: 補間のために、描画はこれだけ過去を見る
    const MAX_STOCK = 60, ENERGY_MAX = 120, ENERGY_UNLOCK = 1 / 3, ABS_R = 30;
    const BTN_ABS = { x: W - 150, y: H - 62, r: 40 }, BTN_REL = { x: W - 60, y: H - 62, r: 40 };

    const keys = new Set();
    let opened = false;
    let ws = null, room = null, seat = -1, joinCode = "";
    let errorTimer = 0, reconnectTimer = 0, reconnectDelay = 1000, manuallyClosed = false;
    let pingTimer = 0, inputTimer = 0, rafId = 0, lastFrame = 0;
    let snaps = []; // { t: 受け取った時刻(ms), s: サーバーの状態 }
    let me = { x: 260, y: 440 }; // 自分の機体（手元の位置）
    let rtt = 0; // 往復時間 ms
    let dragId = -1, absId = -1, relId = -1, target = null;
    let lastSent = { px: -1, py: -1, a: false, r: false, at: 0 };
    let prevPhase = "lobby";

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
            send({ t: "ping", c: Date.now() });
        };
        ws.onmessage = (e) => {
            let m;
            try { m = JSON.parse(e.data); } catch { return; }
            if (m.t === "joined") {
                seat = m.seat;
                onState(m.state);
                roomInput.value = room.code;
                history.replaceState(null, "", `/play?coop=1&room=${room.code}`);
                inviteRow.classList.remove("coop-hide");
                createBtn.disabled = true;
                joinBtn.disabled = true;
                renderLobby();
            } else if (m.t === "state") {
                onState(m.s);
                renderLobby();
            } else if (m.t === "pong") {
                const d = Date.now() - m.c;
                rtt = rtt ? rtt * 0.7 + d * 0.3 : d;
            } else if (m.t === "error") {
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

    // サーバーの状態を受け取る。補間のために、時刻つきで少しだけ溜めておく
    function onState(s) {
        room = s;
        const now = performance.now();
        if (s.phase === "play") {
            if (prevPhase !== "play") snaps = []; // 新しい挑戦: 前の状態を捨てる
            snaps.push({ t: now, s });
            if (snaps.length > 8) snaps.shift();
        } else if (s.phase === "lobby") snaps = []; // 撃破・全滅のときは、最後の画面を残す
        const srv = s.players && s.players[seat];
        if (srv && (s.phase !== "play" || prevPhase !== "play")) me = { x: srv.x, y: srv.y }; // 開始・ロビーでは、サーバーの位置に合わせる
        prevPhase = s.phase;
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
    const GAME_KEYS = ["arrowup", "arrowdown", "arrowleft", "arrowright", " ", "enter"];
    document.addEventListener("keydown", (e) => {
        if (!opened) return;
        if (e.key === "Escape" && !(room && room.phase === "play")) {
            e.stopPropagation(); // script.js (window) に Esc を渡さない
            close();
            return;
        }
        if (e.target && e.target.tagName === "INPUT") return; // 名前・部屋コードの入力中は操作キーにしない
        const k = e.key.toLowerCase();
        if (GAME_KEYS.includes(k) && room && room.phase === "play") e.preventDefault(); // Space・Enter でページや押したボタンが動かないように
        keys.add(k);
    });
    document.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => { keys.clear(); dragId = absId = relId = -1; target = null; });

    const inBtn = (p, b) => Math.hypot(p.x - b.x, p.y - b.y) <= b.r + 10;
    function point(e) {
        const r = canvas.getBoundingClientRect();
        return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
    }
    canvas.addEventListener("pointerdown", (e) => {
        const p = point(e);
        canvas.setPointerCapture(e.pointerId);
        if (inBtn(p, BTN_ABS)) absId = e.pointerId;
        else if (inBtn(p, BTN_REL)) relId = e.pointerId;
        else { dragId = e.pointerId; target = p; }
        e.preventDefault();
    });
    canvas.addEventListener("pointermove", (e) => { if (e.pointerId === dragId) target = point(e); });
    const release = (e) => {
        if (e.pointerId === dragId) { dragId = -1; target = null; }
        if (e.pointerId === absId) absId = -1;
        if (e.pointerId === relId) relId = -1;
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    const wantAbsorb = () => keys.has(" ") || absId >= 0;
    const wantRelease = () => keys.has("enter") || relId >= 0;

    // 自分の機体を手元で動かす（サーバーと同じ速さ・同じ範囲）
    function moveMe(dt) {
        const srv = room && room.players && room.players[seat];
        if (!room || room.phase !== "play" || !srv || !srv.alive) return;
        let x = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
        let y = (keys.has("s") || keys.has("arrowdown") ? 1 : 0) - (keys.has("w") || keys.has("arrowup") ? 1 : 0);
        if (target) {
            const dx = target.x - me.x, dy = target.y - me.y, d = Math.hypot(dx, dy);
            if (d > 6) { x = dx / d; y = dy / d; } else x = y = 0;
        }
        const n = Math.hypot(x, y) || 1, k = Math.min(1, Math.hypot(x, y));
        me.x = Math.max(20, Math.min(W - 20, me.x + (x / n) * k * SPEED * dt * 60));
        me.y = Math.max(130, Math.min(H - 24, me.y + (y / n) * k * SPEED * dt * 60));
    }

    // 位置と、吸収・放出ボタンの状態をサーバーへ。変わったときはすぐ、変わらなくても 0.25 秒ごと
    function sendInput() {
        if (!room || room.phase !== "play") return;
        const now = performance.now();
        const cur = { px: Math.round(me.x), py: Math.round(me.y), a: wantAbsorb(), r: wantRelease() };
        const changed = Math.abs(cur.px - lastSent.px) + Math.abs(cur.py - lastSent.py) > 0 || cur.a !== lastSent.a || cur.r !== lastSent.r;
        if (!changed && now - lastSent.at < 250) return;
        lastSent = { ...cur, at: now };
        send({ t: "input", x: 0, y: 0, ...cur });
    }

    /* ---------- ロビー表示 ---------- */
    function renderLobby() {
        const p = room.players || [], full = p.every(Boolean);
        if (room.phase === "play") {
            lobby.hidden = true;
            if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // Space / Enter で押したボタンが反応しないように
            return;
        }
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

    /* ---------- 補間 ---------- */
    // 描く時刻(今 - RENDER_DELAY)をはさむ 2 つの状態 a, b と、その間の位置 k (0..1) を返す
    function pick(rt) {
        const n = snaps.length;
        if (!n) return null;
        if (rt >= snaps[n - 1].t) return { a: snaps[n - 1].s, b: snaps[n - 1].s, k: 1 };
        if (rt <= snaps[0].t) return { a: snaps[0].s, b: snaps[0].s, k: 1 };
        for (let i = 0; i < n - 1; i++)
            if (rt >= snaps[i].t && rt <= snaps[i + 1].t) return { a: snaps[i].s, b: snaps[i + 1].s, k: (rt - snaps[i].t) / (snaps[i + 1].t - snaps[i].t) };
        return { a: snaps[n - 1].s, b: snaps[n - 1].s, k: 1 };
    }
    const mix = (p, q, k) => p + (q - p) * k;
    // id つきの配列（[id, x, y, ...]）を補間する。a に無いもの（出たばかり）はそのまま
    function mixList(la, lb, k) {
        if (la === lb) return lb;
        const old = new Map(la.map((e) => [e[0], e]));
        return lb.map((e) => {
            const o = old.get(e[0]);
            return o ? [e[0], mix(o[1], e[1], k), mix(o[2], e[2], k), ...e.slice(3)] : e;
        });
    }

    /* ---------- 描画 ---------- */
    const heart = (n) => "♥".repeat(Math.max(0, n));
    function drawShip(x, y, color, alpha) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(x, y - 16); ctx.lineTo(x - 13, y + 12); ctx.lineTo(x, y + 6); ctx.lineTo(x + 13, y + 12); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
    }
    function bar(x, y, w, h, ratio, color, back = "#26314a") {
        ctx.fillStyle = back; ctx.fillRect(x, y, w, h);
        ctx.fillStyle = color; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), h);
    }
    function circleBtn(b, label, on, color) {
        ctx.globalAlpha = on ? 0.9 : 0.4;
        ctx.fillStyle = on ? color : "#1c2740";
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = on ? "#06231f" : "#dfe8ff"; ctx.font = "bold 16px system-ui"; ctx.textAlign = "center";
        ctx.fillText(label, b.x, b.y + 6);
    }

    function draw(now) {
        if (!opened) return;
        rafId = requestAnimationFrame(draw);
        const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
        lastFrame = now;
        moveMe(dt);

        ctx.clearRect(0, 0, W, H);
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, "#121c34");
        g.addColorStop(1, "#090d19");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        const tick = (room && room.tick) || Math.floor(now / 16);
        for (let i = 0; i < 60; i++) {
            ctx.fillStyle = "#c6e5ff44";
            ctx.fillRect((i * 167 + Math.floor(tick * 0.3)) % W, (i * 79) % H, 2, 2);
        }
        ctx.textAlign = "center";
        const v = room && room.phase !== "lobby" ? pick(performance.now() - RENDER_DELAY) : null;
        if (!v) {
            if (!room) { ctx.fillStyle = "#fff"; ctx.font = "26px system-ui"; ctx.fillText("友達を呼んで、ふたりで挑もう", W / 2, 275); }
            drawPing();
            return;
        }
        const { a, b, k } = v, s = room; // s = 最新の状態（体力・ストックなど、補間しない値）
        const bx = mix(a.boss.x, b.boss.x, k), by = b.boss.y;

        // ボスのHP・波・バリア
        const hp = Math.max(0, s.hp);
        bar(170, 24, 620, 14, hp / s.maxHp, "#fb5574");
        ctx.fillStyle = "#fff"; ctx.font = "13px system-ui";
        ctx.fillText(`BOSS ${hp} / ${s.maxHp}`, W / 2, 19);
        ctx.textAlign = "left"; ctx.fillStyle = "#9fb0d0"; ctx.fillText(`WAVE ${s.wave}`, 14, 22); ctx.textAlign = "center";
        // ボス本体
        ctx.save(); ctx.translate(bx, by); ctx.fillStyle = "#f35172"; ctx.beginPath();
        ctx.moveTo(0, -40); ctx.lineTo(48, 0); ctx.lineTo(34, 36); ctx.lineTo(-34, 36); ctx.lineTo(-48, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillRect(-16, -3, 9, 7); ctx.fillRect(7, -3, 9, 7); ctx.restore();
        if (s.boss.barrier) {
            ctx.strokeStyle = "#8ff5e0"; ctx.lineWidth = 3; ctx.globalAlpha = 0.55 + 0.25 * Math.sin(now / 160);
            ctx.beginPath(); ctx.arc(bx, by, 56, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        } else {
            bar(W / 2 - 110, 44, 220, 6, s.boss.open / 480, "#8ff5e0");
            ctx.fillStyle = "#8ff5e0"; ctx.font = "12px system-ui"; ctx.fillText("バリア解除中！ 撃ち込め", W / 2, 62);
        }
        // 雑魚
        for (const z of mixList(a.minions, b.minions, k)) {
            ctx.fillStyle = "#c06cff"; ctx.beginPath(); ctx.arc(z[1], z[2], 16, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#fff"; ctx.fillRect(z[1] - 7, z[2] - 3, 4, 5); ctx.fillRect(z[1] + 3, z[2] - 3, 4, 5);
            bar(z[1] - 12, z[2] - 26, 24, 3, z[3] / 4, "#ffcf5a", "#3a2a4a");
        }
        // 敵の弾: 水色 = 吸える / ピンク = 吸えない
        for (const q of mixList(a.bullets, b.bullets, k)) {
            ctx.beginPath(); ctx.arc(q[1], q[2], q[3], 0, Math.PI * 2);
            if (q[4]) { ctx.fillStyle = "#6fe8ff"; ctx.fill(); }
            else { ctx.fillStyle = "#ff4f9a"; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke(); }
        }
        // 撃ち返した弾
        for (const q of mixList(a.shots, b.shots, k)) {
            ctx.fillStyle = q[3] ? "#ffd36b" : "#e6fbff";
            ctx.beginPath(); ctx.arc(q[1], q[2], q[3] ? 4 : 3, 0, Math.PI * 2); ctx.fill();
        }
        // 自機（ふたり）
        (s.players || []).forEach((p, i) => {
            if (!p) return;
            const pa = a.players[i], pb = b.players[i];
            const own = i === seat;
            const x = own ? me.x : pa && pb ? mix(pa.x, pb.x, k) : p.x, y = own ? me.y : pa && pb ? mix(pa.y, pb.y, k) : p.y;
            const color = i ? "#ba8cff" : "#4fe6ec";
            drawShip(x, y, color, p.alive ? (p.inv % 8 < 4 && p.inv > 0 ? 0.5 : 1) : 0.3);
            if (p.alive && p.abs) {
                ctx.strokeStyle = "#8ff5e0"; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
                ctx.beginPath(); ctx.arc(x, y, ABS_R, now / 300, now / 300 + 6.2); ctx.stroke(); ctx.setLineDash([]);
            }
            ctx.fillStyle = "#fff"; ctx.font = "13px system-ui"; ctx.textAlign = "center";
            ctx.fillText(`${i + 1}P ${p.name}　${heart(p.hp)}`, x, y + 30);
            if (!p.alive) {
                ctx.fillStyle = p.lost ? "#ff8aa0" : "#ffe49c";
                ctx.fillText(p.lost ? "復帰できない…" : `近づいて救助！ ${Math.ceil(p.down / 60)}`, x, y - 26);
            } else if (!own) {
                ctx.fillStyle = p.stock >= MAX_STOCK ? "#ffd36b" : "#8ff5e0";
                ctx.fillText(p.stock >= MAX_STOCK ? "奥義 READY" : `ストック ${p.stock}`, x, y + 46);
            }
        });
        // 自分のストックとゲージ
        const me2 = s.players[seat];
        if (me2) {
            const full = me2.stock >= MAX_STOCK;
            bar(14, H - 40, 300, 10, me2.stock / MAX_STOCK, full ? "#ffd36b" : "#8ff5e0");
            bar(14, H - 22, 300, 8, me2.en / ENERGY_MAX, me2.lock ? "#7a4f60" : "#6aa7ff");
            ctx.fillStyle = "#9fb0d0"; ctx.fillRect(14 + 300 * ENERGY_UNLOCK - 1, H - 24, 2, 12);
            ctx.textAlign = "left"; ctx.font = "12px system-ui";
            ctx.fillStyle = full ? "#ffd36b" : "#cfe";
            ctx.fillText(full ? "奥義 READY！ Enter 長押しで一気に放出（満タン中は吸えない）" : `ストック ${me2.stock}/${MAX_STOCK}　Space 長押し = 吸収 / Enter 長押し = 放出`, 14, H - 46);
            ctx.fillStyle = me2.lock ? "#ff8aa0" : "#9fb0d0";
            ctx.fillText(me2.lock ? "吸収ゲージ切れ…回復を待って" : "吸収ゲージ", 322, H - 14);
            ctx.textAlign = "center";
        }
        circleBtn(BTN_ABS, "吸収", wantAbsorb(), "#8ff5e0");
        circleBtn(BTN_REL, "放出", wantRelease(), "#ffd36b");
        // 奥義のフラッシュ・メッセージ
        if (s.ult > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.6, s.ult / 30)})`; ctx.fillRect(0, 0, W, H); }
        if (s.message) { ctx.fillStyle = "#fff"; ctx.font = "bold 22px system-ui"; ctx.textAlign = "center"; ctx.fillText(s.message, W / 2, 490); }
        drawPing();
    }
    function drawPing() {
        if (!rtt) return;
        ctx.textAlign = "right"; ctx.font = "12px system-ui";
        ctx.fillStyle = rtt < 80 ? "#8ff5a0" : rtt < 180 ? "#ffe49c" : "#ff8aa0";
        ctx.fillText(`通信 ${Math.round(rtt)}ms`, W - 12, 20);
        ctx.textAlign = "center";
    }

    /* ---------- 開く / 閉じる ---------- */
    function resetScreen() {
        room = null; seat = -1; target = null; keys.clear(); snaps = []; prevPhase = "lobby"; rtt = 0;
        dragId = absId = relId = -1;
        lastSent = { px: -1, py: -1, a: false, r: false, at: 0 };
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
        pingTimer = setInterval(() => send({ t: "ping", c: Date.now() }), 2000); // 往復時間の測定と、無通信による切断の防止
        inputTimer = setInterval(sendInput, 33);
        lastFrame = 0;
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

    window.Coop = { open, close, isOpen: () => opened, state: () => ({ room, me, rtt, snaps: snaps.length }) }; // state(): テスト用の読み取り専用

    // 招待リンクから来たら、そのまま開いて部屋に参加する
    const params = new URLSearchParams(location.search);
    if (params.get("coop") || params.get("room")) open(params.get("room") || "");
})();
