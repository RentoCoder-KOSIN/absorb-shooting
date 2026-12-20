"use strict";

/* Shared one-time purchase UI. A paid feature opens it with PaymentsShop.open(itemId). */
(function () {
    const LEGAL_LINKS = [
        { label: "利用規約", href: "/legal/terms.html" },
        { label: "プライバシーポリシー", href: "/legal/privacy.html" },
        { label: "特定商取引法に基づく表記", href: "/legal/commerce.html" },
    ];
    const state = { itemId: "", me: null, items: [], busy: false, message: "", tab: "login", waiting: false, view: "item" }; // view: "item" = one product / "catalog" = the shop list
    let overlay = null;

    async function api(method, path, body) {
        const res = await fetch(path, {
            method,
            credentials: "same-origin",
            headers: body ? { "Content-Type": "application/json" } : {},
            body: body ? JSON.stringify(body) : undefined,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "エラー (" + res.status + ")");
        return data;
    }
    const item = () => state.items.find((entry) => entry.id === state.itemId);
    const owned = () => !!(state.me && state.me.owned.includes(state.itemId));
    async function refresh() {
        state.me = await api("GET", "/api/auth/me");
        state.items = (await api("GET", "/api/items")).items;
        ownedCache = state.me.owned || [];
    }

    /* ---- what this account owns (from the server) and the ship skin it wears (this browser only) ---- */
    const SKIN_KEY = "shootingSkin";
    const CATALOG_KINDS = ["skin", "pass"];
    // ship colours: the game draws the ship with skinColor() (script.js asks PaymentsShop.skinColor); the shop previews the same colours
    const SKIN_COLORS = { skin_gold: "#ffb84d", skin_lime: "#a6ff5e", skin_violet: "#b99aff" };
    const DEFAULT_SHIP_COLOR = "#4df";
    let ownedCache = [];
    const readSkin = () => {
        try { return localStorage.getItem(SKIN_KEY) || ""; } catch (_) { return ""; }
    };
    const writeSkin = (id) => {
        try { id ? localStorage.setItem(SKIN_KEY, id) : localStorage.removeItem(SKIN_KEY); } catch (_) {}
    };
    // the skin id the game should draw: "" unless this account really owns the one that was picked
    const skin = () => {
        const id = readSkin();
        return id && ownedCache.includes(id) ? id : "";
    };
    async function loadOwned() {
        try { ownedCache = (await api("GET", "/api/items/mine")).owned || []; } catch (_) {}
    }
    const yen = (n) => "¥" + n.toLocaleString("ja-JP");
    const styles = {
        overlay: { position: "fixed", inset: "0", zIndex: "1000", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", background: "rgba(8,8,20,.88)", fontFamily: "sans-serif", color: "#eef" },
        card: { width: "min(92vw, 400px)", maxHeight: "92vh", overflow: "auto", boxSizing: "border-box", padding: "22px", border: "1px solid #586080", borderRadius: "12px", background: "#1b1b2e" },
        input: { width: "100%", boxSizing: "border-box", margin: "6px 0", padding: "10px", fontSize: "16px", background: "#10101c", color: "#fff", border: "1px solid #556", borderRadius: "6px" },
        button: { width: "100%", margin: "6px 0", padding: "12px", fontSize: "16px", fontWeight: "bold", border: "0", borderRadius: "6px", cursor: "pointer", background: "#7df0db", color: "#101" },
        secondary: { background: "#2a2a3c", color: "#fff", fontWeight: "normal" },
        note: { fontSize: "12px", color: "#aab", lineHeight: "1.6", margin: "8px 0" },
        error: { fontSize: "14px", color: "#f88", margin: "8px 0" },
    };
    function el(tag, attrs = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(attrs)) {
            if (key === "style") Object.assign(node.style, value);
            else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node[key] = value;
        }
        for (const child of children) node.append(child);
        return node;
    }
    const button = (label, action, secondary = false) => el("button", {
        textContent: label,
        onclick: action,
        disabled: state.busy,
        style: { ...styles.button, ...(secondary ? styles.secondary : {}), opacity: state.busy ? ".6" : "1" },
    });

    // a small picture of the ship (the same shape as drawPlayer() in script.js) with cyan / pink bullets beside it,
    // so the buyer sees the colour AND whether the ship gets lost among the bullets
    function shipPreview(color) {
        const canvas = el("canvas", { width: 200, height: 72, style: { display: "block", width: "200px", maxWidth: "100%", borderRadius: "6px", background: "#0b0b16", margin: "6px 0" } });
        let g = null;
        try { g = canvas.getContext("2d"); } catch (_) {}
        if (!g) return canvas;
        for (const [x, y, c] of [[110, 16, "#8ff5e0"], [128, 38, "#ff4f86"], [140, 56, "#ff4f86"], [165, 22, "#8ff5e0"], [186, 52, "#ff4f86"]]) {
            g.fillStyle = c;
            g.beginPath();
            g.arc(x, y, 6, 0, Math.PI * 2);
            g.fill();
        }
        g.save();
        g.translate(46, 40);
        g.scale(2, 2);
        g.globalCompositeOperation = "lighter";
        g.shadowColor = color;
        g.shadowBlur = 18;
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, -15); g.lineTo(11, 10); g.lineTo(0, 6); g.lineTo(-11, 10);
        g.closePath();
        g.fill();
        g.globalCompositeOperation = "source-over";
        const hull = g.createLinearGradient(-8, -8, 8, 9);
        hull.addColorStop(0, "#ffffff");
        hull.addColorStop(0.28, color);
        hull.addColorStop(1, "#25476d");
        g.fillStyle = hull;
        g.beginPath();
        g.moveTo(0, -13); g.lineTo(8, 9); g.lineTo(0, 5); g.lineTo(-8, 9);
        g.closePath();
        g.fill();
        g.fillStyle = "#e9fbff";
        g.beginPath();
        g.ellipse(0, -2, 2.5, 5, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
        return canvas;
    }
    // 邪魔玉パス: the two waiting times side by side
    function passPreview() {
        const bar = (label, sec, color) => el("div", { style: { display: "flex", alignItems: "center", gap: "8px", margin: "4px 0", fontSize: "12px" } },
            el("span", { textContent: label, style: { width: "64px" } }),
            el("div", { style: { height: "10px", width: sec * 20 + "px", background: color, borderRadius: "3px" } }),
            el("span", { textContent: sec + "秒" }),
        );
        return el("div", { style: { margin: "6px 0" } }, el("div", { textContent: "邪魔玉を送れる間隔", style: styles.note }), bar("ふつう", 8, "#667"), bar("パスあり", 3, "#7df0db"));
    }

    function catalogView() {
        const children = [
            el("h2", { textContent: "ショップ", style: { margin: "0 0 4px" } }),
            el("p", { textContent: "どれも買い切りです。ランキングや強さには影響しません。", style: styles.note }),
        ];
        const list = state.items.filter((entry) => CATALOG_KINDS.includes(entry.kind));
        if (state.me && state.me.payments && state.me.payments.accounts === false) {
            children.push(el("p", { textContent: "ただいまアカウントと購入の準備中です。", style: styles.error }));
        } else if (!list.length && !state.busy) {
            children.push(el("p", { textContent: "いま販売中の商品はありません。", style: styles.error }));
        }
        const wearing = skin();
        if (list.some((entry) => entry.kind === "skin")) {
            const base = el("div", { style: { borderTop: "1px solid #335", padding: "10px 0" } },
                el("div", { textContent: "標準の自機（無料）", style: { fontWeight: "bold" } }),
                shipPreview(DEFAULT_SHIP_COLOR),
            );
            base.append(wearing ? button("標準に戻す", () => (writeSkin(""), render()), true) : el("p", { textContent: "装備中", style: { ...styles.note, color: "#8f8" } }));
            children.push(base);
        }
        for (const entry of list) {
            const mine = !!(state.me && state.me.owned.includes(entry.id));
            const row = el("div", { style: { borderTop: "1px solid #335", padding: "10px 0" } },
                el("div", { textContent: entry.name + "　" + yen(entry.priceJpy), style: { fontWeight: "bold" } }),
                el("div", { textContent: entry.description, style: styles.note }),
            );
            if (entry.kind === "skin" && SKIN_COLORS[entry.id]) row.append(shipPreview(SKIN_COLORS[entry.id]));
            if (entry.id === "meddle_pass") row.append(passPreview());
            if (entry.kind === "skin" && mine) {
                const on = wearing === entry.id;
                row.append(button(on ? "装備中（はずす）" : "装備する", () => (writeSkin(on ? "" : entry.id), render()), !on));
            } else if (mine) {
                row.append(el("p", { textContent: "購入済みです。", style: { ...styles.note, color: "#8f8" } }));
            } else {
                row.append(button("購入する", () => open(entry.id)));
            }
            children.push(row);
        }
        if (state.message) children.push(el("p", { textContent: state.message, style: styles.error }));
        children.push(el("p", { style: styles.note }, ...LEGAL_LINKS.map((link) => el("a", { href: link.href, target: "_blank", rel: "noopener", textContent: link.label, style: { color: "#9cf", marginRight: "12px" } }))));
        children.push(button("閉じる", close, true));
        return el("div", { style: styles.card }, ...children);
    }

    function view() {
        if (state.view === "catalog") return catalogView();
        const product = item();
        const children = [el("h2", { textContent: product ? product.name : "購入", style: { margin: "0 0 4px" } })];
        if (product && product.description) children.push(el("p", { textContent: product.description, style: styles.note }));

        if (!product) {
            children.push(el("p", { textContent: "この商品は現在販売していません。", style: styles.error }));
        } else if (state.me && state.me.payments && state.me.payments.accounts === false) {
            children.push(el("p", { textContent: "ただいまアカウントと購入の準備中です。", style: styles.error }));
        } else if (state.waiting) {
            children.push(el("p", { textContent: "決済を確認しています…", style: { margin: "14px 0" } }));
        } else if (owned()) {
            children.push(
                el("p", { textContent: "購入済みです。", style: { margin: "14px 0", color: "#8f8" } }),
                button("Playに戻る", close, true),
            );
        } else if (!state.me || !state.me.user) {
            const name = el("input", { type: "text", placeholder: "ユーザー名（3〜20文字）", autocomplete: "username", maxLength: 20, style: styles.input });
            const pass = el("input", { type: "password", placeholder: "パスワード（8文字以上）", autocomplete: state.tab === "login" ? "current-password" : "new-password", maxLength: 128, style: styles.input });
            const submit = () => run(async () => {
                await api("POST", "/api/auth/" + state.tab, { username: name.value.trim(), password: pass.value });
                await refresh();
            });
            pass.addEventListener("keydown", (event) => event.key === "Enter" && submit());
            const tabs = el("div", { style: { display: "flex", gap: "8px" } },
                button("ログイン", () => ((state.tab = "login"), render()), state.tab !== "login"),
                button("新規登録", () => ((state.tab = "register"), render()), state.tab !== "register"),
            );
            children.push(
                el("p", { textContent: "購入にはアカウントが必要です。", style: styles.note }),
                tabs,
                name,
                pass,
                button(state.tab === "login" ? "ログイン" : "登録する", submit),
                el("p", { textContent: "メールアドレスは登録しません。パスワードを忘れると復旧できません。", style: styles.note }),
            );
        } else {
            const payable = state.me.payments.enabled;
            children.push(
                el("p", { textContent: "ログイン中: " + state.me.user.name, style: styles.note }),
                el("p", { textContent: yen(product.priceJpy) + "（買い切り）", style: { fontSize: "26px", fontWeight: "bold", margin: "8px 0" } }),
                payable ? button("購入する（Stripe）", buy) : el("p", { textContent: "ただいま購入を受け付けていません。", style: styles.error }),
                button("ログアウト", () => run(async () => (await api("POST", "/api/auth/logout"), await refresh())), true),
            );
        }
        if (state.message) children.push(el("p", { textContent: state.message, style: styles.error }));
        children.push(el("p", { style: styles.note }, ...LEGAL_LINKS.map((link) => el("a", { href: link.href, target: "_blank", rel: "noopener", textContent: link.label, style: { color: "#9cf", marginRight: "12px" } }))));
        children.push(button("閉じる", close, true));
        return el("div", { style: styles.card }, ...children);
    }
    function render() {
        if (overlay) overlay.replaceChildren(view());
    }
    async function run(action) {
        state.busy = true;
        state.message = "";
        render();
        try { await action(); }
        catch (error) { state.message = error.message; }
        state.busy = false;
        render();
    }
    async function buy() {
        await run(async () => {
            const result = await api("POST", "/api/payments/checkout", { itemId: state.itemId });
            window.location.href = result.url;
        });
    }
    async function open(itemId) {
        if (typeof itemId !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(itemId)) throw new Error("商品IDが正しくありません。");
        state.itemId = itemId;
        state.view = "item";
        if (!overlay) {
            overlay = el("div", { style: styles.overlay });
            for (const type of ["keydown", "keyup", "keypress"]) overlay.addEventListener(type, (event) => event.stopPropagation());
            overlay.addEventListener("pointerdown", (event) => event.stopPropagation());
            document.body.append(overlay);
        }
        state.message = "";
        render();
        await run(refresh);
    }
    // the shop list (skins / 邪魔玉パス). The single-product screen above does the login and the Stripe part
    async function openCatalog(returned) {
        state.itemId = "";
        state.view = "catalog";
        if (!overlay) {
            overlay = el("div", { style: styles.overlay });
            for (const type of ["keydown", "keyup", "keypress"]) overlay.addEventListener(type, (event) => event.stopPropagation());
            overlay.addEventListener("pointerdown", (event) => event.stopPropagation());
            document.body.append(overlay);
        }
        state.message = returned === "cancel" ? "購入をキャンセルしました。" : "";
        render();
        await run(refresh);
        if (returned === "success") {
            // the Stripe webhook may arrive a moment after the browser: look again a few times
            state.message = "決済を確認しています…";
            render();
            for (let attempt = 0; attempt < 5 && overlay && state.view === "catalog"; attempt++) {
                await new Promise((resolve) => setTimeout(resolve, 2000));
                try { await refresh(); } catch (_) {}
                render();
            }
            if (overlay && state.view === "catalog") {
                state.message = "反映されない場合は、少し待ってから開き直してください。";
                render();
            }
        }
    }
    function close() {
        if (overlay) overlay.remove();
        overlay = null;
        state.waiting = false;
    }
    async function afterCheckout() {
        const query = new URLSearchParams(location.search);
        const result = query.get("purchase");
        const itemId = query.get("item");
        if (!result) return;
        history.replaceState(null, "", location.pathname);
        if (!itemId) return openCatalog(result); // the checkout return address has no item id: show the shop
        await open(itemId);
        if (result === "cancel") {
            state.message = "購入をキャンセルしました。";
            return render();
        }
        state.waiting = true;
        render();
        for (let attempt = 0; attempt < 30 && !owned() && overlay; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            try { await refresh(); } catch (_) {}
        }
        state.waiting = false;
        if (!owned()) state.message = "購入確認に時間がかかっています。少し待ってからもう一度開いてください。";
        render();
    }

    window.PaymentsShop = { open, openCatalog, close, skin, skinColor: (id) => SKIN_COLORS[id] || "", owns: (itemId) => ownedCache.includes(itemId) };
    document.addEventListener("DOMContentLoaded", () => {
        loadOwned();
        afterCheckout().catch(() => {});
    });
})();
