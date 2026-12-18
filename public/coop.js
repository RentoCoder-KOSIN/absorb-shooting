"use strict";
(() => {
    const canvas = document.getElementById("game"), ctx = canvas.getContext("2d");
    const lobby = document.getElementById("lobby"), status = document.getElementById("status");
    const roomInput = document.getElementById("roomCode"), inviteRow = document.getElementById("inviteRow");
    const keys = new Set(); let ws, room = null, seat = -1, target = null, errorTimer;
    let reconnectTimer = null, reconnectDelay = 1000, manuallyClosed = false;
    const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
    function joinRoom(code) { send({ t: "join", code: String(code).toUpperCase(), name: playerName() }); }
    const playerName = () => document.getElementById("name").value.trim() || "プレイヤー";
    function connect() {
        const proto = location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${location.host}/coop-ws`);
        ws.onopen = () => {
            reconnectDelay = 1000;
            status.textContent = "通信しました";
            clearTimeout(errorTimer);
            const code = room?.code || new URLSearchParams(location.search).get("room");
            if (code) joinRoom(code);
        };
        ws.onmessage = (e) => {
            let m; try { m = JSON.parse(e.data); } catch { return; }
            if (m.t === "joined") { seat = m.seat; room = m.state; roomInput.value = room.code; history.replaceState(null, "", `/coop?room=${room.code}`); inviteRow.classList.remove("hide"); document.getElementById("create").disabled = true; document.getElementById("join").disabled = true; renderLobby(); }
            if (m.t === "state") { room = m.s; renderLobby(); }
            if (m.t === "error") { status.textContent = m.message; clearTimeout(errorTimer); errorTimer = setTimeout(() => status.textContent = "", 4000); }
        };
        ws.onclose = () => {
            if (manuallyClosed) return;
            status.textContent = "通信が切れました。再接続しています…";
            clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(connect, reconnectDelay);
            reconnectDelay = Math.min(reconnectDelay * 2, 15000);
        };
    }
    // Lobby screens can stay open without gameplay traffic. Keep reverse proxies from
    // treating the WebSocket as idle; the server answers this application heartbeat.
    setInterval(() => send({ t: "ping" }), 20000);
    document.getElementById("create").onclick = () => send({ t: "create", name: playerName() });
    document.getElementById("join").onclick = () => joinRoom(roomInput.value.trim());
    document.getElementById("start").onclick = () => send({ t: room?.phase === "lobby" ? "start" : "again" });
    document.getElementById("share").onclick = async () => {
        const ended = room && ["clear", "over"].includes(room.phase);
        const url = ended ? `${location.origin}/coop` : `${location.origin}/coop?room=${room?.code || roomInput.value}`;
        const names = (room?.players || []).filter(Boolean).map((p) => p.name).join(" & ");
        const data = ended
            ? { title: "ふたりでボス討伐", text: room.phase === "clear" ? `${names} でボス撃破！ 次はあなたも友達と挑戦しよう。` : `${names} でボスに挑戦！ 次は一緒に倒そう。`, url }
            : { title: "ふたりでボス討伐", text: "協力ボス戦に参加して！ ふたりで倒そう。", url };
        try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(url); status.textContent = "招待リンクをコピーしました！"; } }
        catch (_) { try { await navigator.clipboard.writeText(url); status.textContent = "招待リンクをコピーしました！"; } catch { status.textContent = url; } }
    };
    document.addEventListener("keydown", (e) => { const k = e.key.toLowerCase(); if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault(); keys.add(k); });
    document.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
    function point(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX-r.left)*960/r.width, y: (e.clientY-r.top)*540/r.height }; }
    canvas.addEventListener("pointerdown", (e) => { target = point(e); canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => { if (e.buttons) target = point(e); });
    canvas.addEventListener("pointerup", () => { target = null; });
    function inputTick() {
        if (room?.phase !== "play") return;
        let x = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
        let y = (keys.has("s") || keys.has("arrowdown") ? 1 : 0) - (keys.has("w") || keys.has("arrowup") ? 1 : 0);
        if (target) { const me = room.players[seat]; if (me) { const dx=target.x-me.x, dy=target.y-me.y, d=Math.hypot(dx,dy); if (d>12) { x=dx/d; y=dy/d; } else x=y=0; } }
        const n = Math.hypot(x,y)||1; send({ t: "input", x:x/n, y:y/n });
    }
    setInterval(inputTick, 50);
    function renderLobby() {
        const p = room.players || [], full = p.every(Boolean);
        if (room.phase === "play") { lobby.hidden = true; return; }
        lobby.hidden = false;
        if (room.phase === "lobby") {
            document.getElementById("panelTitle").textContent = full ? "チーム結成！" : "友達を招待しよう";
            document.getElementById("panelText").textContent = full ? "ふたりそろった！ 出撃してボスを倒そう。" : `部屋コード ${room.code} を友達に送ってね。`;
            status.textContent = p.map((x,i)=>x ? `${i+1}P ${x.name} 参加中` : `${i+1}P 友達を待っています…`).join("　 /　 ");
            document.getElementById("start").disabled = !(full && seat === 0);
            document.getElementById("start").textContent = "出撃";
        } else {
            document.getElementById("panelTitle").textContent = room.phase === "clear" ? "撃破成功！" : "再挑戦しよう";
            document.getElementById("panelText").textContent = `${room.message}　ボスのHP ${Math.max(0,room.hp)}/${room.maxHp}`;
            status.textContent = "ふたりの戦果をスクリーンショットで投稿しよう！";
            document.getElementById("start").disabled = seat !== 0 || !full;
            document.getElementById("start").textContent = "もう一度";
            document.getElementById("share").textContent = "結果をSNSに投稿";
        }
        inviteRow.classList.remove("hide");
    }
    function draw() {
        ctx.clearRect(0,0,960,540); const g=ctx.createLinearGradient(0,0,0,540); g.addColorStop(0,"#121c34"); g.addColorStop(1,"#090d19"); ctx.fillStyle=g; ctx.fillRect(0,0,960,540);
        for(let i=0;i<60;i++){const x=(i*167+Math.floor((room?.tick||0)*.15))%960,y=(i*79)%540;ctx.fillStyle="#c6e5ff44";ctx.fillRect(x,y,2,2);}
        if (!room) { ctx.fillStyle="#fff";ctx.font="26px system-ui";ctx.textAlign="center";ctx.fillText("友達を呼んで、ふたりで挑もう",480,275);requestAnimationFrame(draw);return; }
        const hp=Math.max(0,room.hp);ctx.fillStyle="#26314a";ctx.fillRect(170,24,620,14);ctx.fillStyle="#fb5574";ctx.fillRect(170,24,620*hp/room.maxHp,14);ctx.fillStyle="#fff";ctx.font="13px system-ui";ctx.textAlign="center";ctx.fillText(`BOSS ${hp} / ${room.maxHp}`,480,19);
        const bx=room.boss?.x||480; ctx.save();ctx.translate(bx,95);ctx.fillStyle="#f35172";ctx.beginPath();ctx.moveTo(0,-40);ctx.lineTo(48,0);ctx.lineTo(34,36);ctx.lineTo(-34,36);ctx.lineTo(-48,0);ctx.closePath();ctx.fill();ctx.fillStyle="#fff";ctx.fillRect(-16,-3,9,7);ctx.fillRect(7,-3,9,7);ctx.restore();
        for(const b of room.bullets||[]){ctx.fillStyle="#a9f4ff";ctx.fillRect(b[0]-2,b[1]-8,4,12);} for(const b of room.enemyShots||[]){ctx.fillStyle="#ffb348";ctx.beginPath();ctx.arc(b[0],b[1],8,0,Math.PI*2);ctx.fill();}
        (room.players||[]).forEach((p,i)=>{if(!p)return;ctx.globalAlpha=p.alive?(p.inv%8<4?.5:1):.32;ctx.fillStyle=i?"#ba8cff":"#4fe6ec";ctx.beginPath();ctx.moveTo(p.x,p.y-16);ctx.lineTo(p.x-13,p.y+12);ctx.lineTo(p.x,p.y+6);ctx.lineTo(p.x+13,p.y+12);ctx.closePath();ctx.fill();ctx.globalAlpha=1;ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font="13px system-ui";ctx.fillText(`${i+1}P ${p.name}　${"♥".repeat(Math.max(0,p.hp))}`,p.x,p.y+30);});
        if(room.message){ctx.fillStyle="#fff";ctx.font="bold 22px system-ui";ctx.textAlign="center";ctx.fillText(room.message,480,500);} requestAnimationFrame(draw);
    }
    connect(); requestAnimationFrame(draw);
})();
