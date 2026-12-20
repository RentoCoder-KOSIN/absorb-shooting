/* ============================================================================
 *  script.js - ABSORB  (engine)
 *
 *  Game loop, input, drawing. You rarely need to edit this file.
 *  All numbers / bullets / patterns / texts are in config.js (loaded before this file):
 *    H, PI, PLAYER_*, BOSS_*, ORBS, BULLET_TYPES, PACES, PATHS, PATTERNS, SEQUENCES ...
 * ========================================================================== */

/* ============================================================================
 *  8. ENGINE  (you rarely need to edit below this line)
 * ========================================================================== */

/* ---- basic objects ---- */
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
// ---- smartphone: touch flag, render quality (lowered automatically when the game runs slowly) ----
const IS_TOUCH = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
let dprCap = IS_TOUCH ? 2 : 3; // a 3x phone screen has 9x the pixels of a 1x one: cap the backing store
let lowFx = false; // true = no glow (shadowBlur is the most expensive thing canvas does on a phone)
{
    const P = CanvasRenderingContext2D.prototype;
    const blur = Object.getOwnPropertyDescriptor(P, "shadowBlur");
    const color = Object.getOwnPropertyDescriptor(P, "shadowColor");
    if (blur && color && blur.set && color.set) {
        Object.defineProperty(ctx, "shadowBlur", {
            configurable: true,
            get: () => blur.get.call(ctx),
            set: (v) => blur.set.call(ctx, lowFx ? 0 : v),
        });
        Object.defineProperty(ctx, "shadowColor", {
            configurable: true,
            get: () => color.get.call(ctx),
            set: (v) => color.set.call(ctx, lowFx ? "rgba(0,0,0,0)" : v),
        });
    }
}
let W = MIN_W; // logical width (updated by layout())
let CX = W / 2; // horizontal center

const S = {
    TITLE: "title",
    MODE: "mode",
    PRACT: "pract", // practice mode: pick a mode's form to practice
    SELECT: "select",
    PLAY: "play",
    GAG: "gag",
    FAKE: "fake",
    FCLEAR: "fclear",
    OVER: "over",
    WIN: "win",
    WLIST: "wlist", // spectating: list of players who are playing now
    WATCH: "watch", // spectating: watching one of them
    SETTINGS: "settings", // volume settings (opened from the title screen)
};

const PLAYER_START = { x: 240, y: 580 }; // x follows the screen center (see layout())
const BTN_FAKE_RESTART = { x: 170, y: 340, w: 140, h: 60 }; // x follows the screen center
const BTN_GAG_DONE = { x: 150, y: 420, w: 180, h: 60 }; // x follows the screen center
// the two buttons of a confirmation: side 0 = left, 1 = right (x follows the screen center)
const gagBtn = (side) => ({ x: CX - 150 + side * 160, y: 420, w: 140, h: 60 });
const MODE_BTN = { x: 90, y: 196, w: 300, h: 62, gap: 10 }; // mode select buttons (x follows the screen center)
const modeBack = () => ({ x: 20, y: H - 46, w: 110, h: 30 }); // on the mode select screen (bottom left)
// spectating buttons (x follows the screen center)
const watchBtn = () => ({ x: CX - 70, y: 588, w: 140, h: 30 }); // on the title screen
const watchRow = (i) => ({ x: CX - 150, y: 120 + i * 52, w: 300, h: 44 }); // one playing person
const watchBack = () => ({ x: 20, y: H - 46, w: 110, h: 30 });
// settings screen (x follows the screen center): rows 0 = BGM volume, 1 = sound effect volume, 2 = mute (3 = back, keyboard only)
const settingsBtn = () => ({ x: 20, y: H - 46, w: 110, h: 30 }); // on the title screen (bottom left)
const aiBtn = () => ({ x: W - 130, y: H - 46, w: 110, h: 30 }); // on the title screen (bottom right): the AI plays (ai.js)
const shopBtn = () => ({ x: 20, y: H - (W < 560 ? 78 : 82), w: 110, h: 30 }); // on the title screen (above the settings button): the shop (shop.js)
const setRow = (i) => ({ x: CX - 150, y: 150 + i * 90, w: 300, h: 72 });
const setTrack = (i) => {
    const r = setRow(i);
    return { x: r.x + 18, y: r.y + 46, w: r.w - 36, h: 8 };
};
const modeBtn = (i) => ({
    x: MODE_BTN.x,
    y: MODE_BTN.y + i * (MODE_BTN.h + MODE_BTN.gap),
    w: MODE_BTN.w,
    h: MODE_BTN.h,
});

/* ---- game state ---- */
let state; // current screen
let player; // { x, y, hp, inv }
let fx = []; // particles and rings: { x, y, vx, vy, r, life, max, color, ring?, grow? }
let shake = 0; // frames of screen shake left
let bossFlash = 0; // frames the boss is drawn with a white flash (after being hit)
let boss; // { x, y, hp, max }
let bullets, beams, shots, orbs, queue, history;
// 吸収システム (config.js の ABSORB_*): ストック・雑魚・バリア・放出ボタン
let stock = 0; // 吸収して溜めた弾の数（放出で撃ち返す）
let absorbed = 0; // この挑戦で吸収した弾の数
let minions = []; // 雑魚: { bx, by, x, y, hp, cd, ph }
let barrier = true; // true の間はボスにダメージが入らない（雑魚を全滅させると消える）
let barrierT = 0; // バリアが消えている残りフレーム
let waveNo = 0; // この形態で何波目か
let absMsg = null; // 画面下のメッセージ: { text, t }
let absHint = true; // 出撃直後だけ操作説明を出す
let fireBtnId = -1; // 放出ボタンを押している指（pointerId）。-1 = 押していない
let absorbBtnId = -1; // 吸収ボタンを押している指（pointerId）
let absEnergy = 0; // 吸収ゲージ（0 .. ABSORB_ENERGY_MAX）。Space を押している間だけ減る
let absLocked = false; // true: ゲージが空になって Space が使えない（ABSORB_ENERGY_UNLOCK まで戻ると解除）
let absorbing = false; // このフレーム、吸収が働いているか（水色の弾を吸えるのは true の間だけ）
let wasFull = false; // 前のフレームにストックが満タンだったか（満タンになった瞬間に「奥義 READY」を出す）
let ultFlash = 0; // 奥義を撃った直後の画面フラッシュ（残りフレーム）
let hazards = []; // blast markers of the いろんな攻撃 patterns: { x, y, r, delay, life, age, done, burst } (see hazard())
let gameMode = MODES[0]; // the chosen mode (see MODES in config.js)
let modeIdx = 0; // highlighted entry on the mode select screen
let practice = false; // true while playing in practice mode (never recorded)
let practMode = 0; // practice screen: index in MODES
let practForm = 0; // practice screen: highlighted form (0 = form 1)
let practScroll = 0; // practice screen: the first form row that is shown (the いろんな攻撃 list is longer than the screen)
let speedMul; // bullet speed multiplier (grows with some orbs)
let dmgMul; // damage multiplier (green orb: 2, red orb: 3)
let phase; // progress: the form you are on (0 .. formCount() - 1). Score and form changes use this
let detour; // true while fighting the form 1 boss because of the yellow orb
let detourSave; // { hp, max, patIdx } of the form to return to after the detour
let patIdx, patTime; // position in SEQUENCES and frames since the current step started
let frame; // global frame counter
let selectMap = [...SELECT_ORBS]; // effect of each selection orb (shuffled at every selection after form 1)
let lastOrbSpawnFrame = -9999; // frame of the last orb that fell (see ORB_MIN_GAP)
let lastOrbColor = null; // the last colour (SELECT_ORBS id) that fell from the sky: the base of the next selection
let selectRandom = false; // false: the selection after form 1 (original behavior), true: the selections after form 2 and later
let selectHover = -1; // orb currently under the mouse on the selection screen
let fakeTimer, clearTimer, gagText, tauntText;
let fakeCount; // purple orbs taken in this run (decides how long the fake game over lasts)
let invertTimer; // frames left of reversed controls
let swapTimer = 0; // frames left of the colour swap (green orb): cyan bullets hurt, red ones can be absorbed
let gagStep, gagLock; // gag confirmation progress / press cooldown
let gagSwap; // true: the "はい" button is on the right and "いいえ" on the left (changes at random)
let keyHealUsed; // the random-key heal was used
let secretKey; // the one key that heals (chosen at random every game)
let keyDebug; // { text, t } debug text of the last pressed key
let formSplits; // run time (ms) at the moment each form was defeated, null = not defeated yet
let runFrames, formFrames; // frames spent actually playing: whole run / current form (this is the score)
let usedAdmin; // invincible mode was on at some point in this run -> not recorded
let lastRun; // the finished run: { mode, form, cleared, formMs, totalMs, splits, hp, score, parts, rank }
let runToken = 0; // identifies the finished run (a restart cancels a pending name entry)
let scoreOpen = false; // the name entry panel is open
// --- GAME OVER taunt: what the boss says depends on how the player played (see chooseGameOverTaunt) ---
let runStats = { hits: 0, hitFrames: [], movingFrames: 0, grazes: 0 }; // this run: hits taken (run frame of each), frames the player moved
let loseStreak = 0; // losses in a row in this browser session (a real CLEAR resets it; practice / AI runs do not count)
let prevSurviveFrames = null; // survival (frames) of the previous loss in the streak, null = none yet
let recentTaunts = []; // the last few lines shown, so the same line does not come twice in a row

// The form that is actually being fought: form 1 during a detour, otherwise the progress form.
// It decides the attack list, the form name on screen and the taunt.
const fightForm = () => (detour ? 0 : phase);
// Per-mode values: the number of forms, the HP of a form and the attack lists come from the chosen mode
const formCount = () => gameMode.bossHp.length;
const bossHpOf = (i) => gameMode.bossHp[i];
const sequencesOf = () => gameMode.sequences;
// Mode select entries: the real modes + the practice mode (the last entry, index MODES.length)
const MODE_MENU = [
    ...MODES,
    {
        id: "practice",
        label: "練習モード",
        desc: "形態を選んで練習（記録なし）",
        color: "#6d6",
    },
    {
        id: "coop",
        label: "ふたりで協力",
        desc: "友達とリンクで合流して、ふたりでボス討伐",
        color: "#7df0db",
    },
];
const PRACTICE_IDX = MODES.length;
const COOP_IDX = MODES.length + 1; // ふたりで協力: coop.js の画面を開く（ゲーム本体の状態は変えない）

// practice screens (all x positions follow the screen center)
// The practice screen has the real modes + the practice-only いろんな攻撃 category (VARIETY_MODE in config.js)
const PRACT_MODES = [...MODES, VARIETY_MODE];
const PRACT_ROWS = 7; // form rows shown at once; a longer list scrolls (W/S, wheel, the arrows on the right)
const practTab = (i) => ({ x: CX - 152 + i * 77, y: 190, w: 74, h: 40 }); // mode tabs (4 tabs)
const practRow = (i) => ({ x: CX - 150, y: 246 + (i - practScroll) * 44, w: 300, h: 40 }); // one row per form
const practRowShown = (i) => i >= practScroll && i < practScroll + PRACT_ROWS;
const practArrow = (dir) => ({ x: CX + 156, y: dir < 0 ? 246 : 246 + (PRACT_ROWS - 1) * 44, w: 34, h: 40 }); // dir -1 = up, 1 = down
const practCanScroll = () => PRACT_MODES[practMode].bossHp.length > PRACT_ROWS;
// the arrows / the wheel scroll the list without moving the highlighted row
function practClampScroll() {
    const n = PRACT_MODES[practMode].bossHp.length;
    practScroll = Math.max(0, Math.min(practScroll, Math.max(0, n - PRACT_ROWS)));
}
// keep the highlighted row (and the scroll position) inside the list
function practFit() {
    const n = PRACT_MODES[practMode].bossHp.length;
    practForm = Math.max(0, Math.min(practForm, n - 1));
    if (practForm < practScroll) practScroll = practForm;
    if (practForm >= practScroll + PRACT_ROWS) practScroll = practForm - PRACT_ROWS + 1;
    practScroll = Math.max(0, Math.min(practScroll, Math.max(0, n - PRACT_ROWS)));
}
// the name of a form on screen: 第◯形態 normally, #NN + the attack's name in いろんな攻撃
const formLabel = (i, mode = gameMode) =>
    mode.uniform
        ? "#" + String(i + 1).padStart(2, "0") + " " + mode.formTitles[i]
        : "第" + FORM_NAMES[i] + "形態";
const practBack = () => ({ x: 10, y: 596, w: 90, h: 32 });
const practRetryBtn = () => ({ x: CX - 150, y: 450, w: 140, h: 46 }); // after game over / practice clear
const practMenuBtn = () => ({ x: CX + 10, y: 450, w: 140, h: 46 });
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const rand = (a, b) => a + Math.random() * (b - a);

// Mode select: apply the mode and start the run
function chooseMode(i) {
    modeIdx = i;
    if (i === PRACTICE_IDX) {
        state = S.PRACT; // practice: pick the mode and the form first
        return;
    }
    if (i === COOP_IDX) {
        if (!aiPlay && window.Coop) window.Coop.open(); // AIは協力プレイを遊べない / coop.js が無ければ何もしない
        return;
    }
    gameMode = MODES[i];
    if (gameMode.ranked) boardMode = gameMode.id; // after the run, the title screen shows this mode's ranking
    speedMul = gameMode.startSpeedMul;
    // the number of forms depends on the mode: prepare the first form and the split times
    boss.hp = boss.max = bossHpOf(0);
    formSplits = Array(formCount()).fill(null);
    RL.reset(); // the boss AI starts a fresh run (what it learned stays)
    state = S.PLAY;
}

// Practice: start the chosen form of the chosen mode (also used to retry)
function startPractice() {
    const keep = { invincible, attackMul, playerMaxHp }; // admin settings stay while practicing
    resetGame();
    invincible = keep.invincible;
    attackMul = keep.attackMul;
    playerMaxHp = keep.playerMaxHp;
    adminInv.checked = invincible;
    syncAdminSliders();
    practice = true;
    modeIdx = practMode;
    gameMode = PRACT_MODES[practMode];
    speedMul = gameMode.startSpeedMul;
    phase = practForm;
    boss.hp = boss.max = bossHpOf(phase);
    formSplits = Array(formCount()).fill(null);
    player.hp = playerMaxHp;
    // the orb selection only happens after a boss defeat: practicing form 2 starts with the original selection
    RL.reset();
    if (phase === 1 && !gameMode.uniform) enterSelect(false); // (いろんな攻撃 has no orbs)
    else state = S.PLAY;
}
// leave the practice and go back to the form list
function exitPractice() {
    const keep = { invincible, attackMul, playerMaxHp };
    resetGame();
    invincible = keep.invincible;
    attackMul = keep.attackMul;
    playerMaxHp = keep.playerMaxHp;
    adminInv.checked = invincible;
    syncAdminSliders();
    state = S.PRACT;
}

function resetGame() {
    paused = false;
    fx = [];
    shake = 0;
    bossFlash = 0;
    practice = false;
    state = S.TITLE;
    selectMap = [...SELECT_ORBS];
    lastOrbColor = null;
    selectRandom = false;
    keyHealUsed = false;
    invertTimer = 0;
    swapTimer = 0;
    secretKey = pick([...SECRET_KEY_CANDIDATES]);
    keyDebug = { text: "", t: 0 };
    attackMul = 1; // admin sliders are NOT carried over to the next run
    playerMaxHp = PLAYER_MAX_HP;
    syncAdminSliders();
    player = { x: PLAYER_START.x, y: PLAYER_START.y, hp: playerMaxHp, inv: 0 };
    bullets = [];
    beams = [];
    hazards = [];
    shots = [];
    orbs = [];
    queue = [];
    history = [];
    absorbReset();
    speedMul = gameMode.startSpeedMul;
    dmgMul = 1;
    phase = 0;
    detour = false;
    detourSave = null;
    fakeCount = 0;
    wallCount = 0; // the first orange wall of a run moves the original way again
    wallWave = true;
    patIdx = 0;
    patTime = 0;
    frame = 0;
    lastOrbSpawnFrame = -9999;
    runFrames = 0;
    formFrames = 0;
    formSplits = Array(formCount()).fill(null);
    invincible = false; // admin mode is NOT carried over to the next run
    adminInv.checked = false; // keep the admin panel checkbox in sync
    usedAdmin = false;
    runStats = { hits: 0, hitFrames: [], movingFrames: 0, grazes: 0 };
    betaReset(); // graze gauge, boss habit, viewer effects start over
    lastRun = null;
    runToken++;
    closeScore();
    fetchScores(); // refresh the ranking shown on the title screen
    boss = { x: CX, y: BOSS_START_Y, hp: bossHpOf(0), max: bossHpOf(0) };
    RL.reset();
}

/* ---- config check: gives a clear message when a name has a typo ---- */
function checkConfig() {
    const fail = (msg) => {
        throw new Error("[config] " + msg);
    };
    for (const id of [
        ...SELECT_ORBS,
        ...ORB_ORDER_MAIN,
        ...ORB_ORDER_PATTERN,
    ])
        if (!ORBS[id]) fail('unknown orb "' + id + '" (see ORBS)');
    for (const m of [...MODES, VARIETY_MODE]) {
        if (!m.bossHp || !m.sequences)
            fail('mode "' + m.id + '" needs bossHp and sequences');
        if (m.sequences.length !== m.bossHp.length)
            fail(
                'mode "' +
                    m.id +
                    '": sequences (' +
                    m.sequences.length +
                    ") and bossHp (" +
                    m.bossHp.length +
                    ") must have the same length",
            );
        if (!m.uniform && m.bossHp.length > FORM_NAMES.length)
            fail('FORM_NAMES is too short for mode "' + m.id + '"');
        for (const form of m.sequences)
            for (const step of form)
                for (const name of step)
                    if (!PATTERNS[name])
                        fail(
                            'unknown pattern "' +
                                name +
                                '" in the sequences of mode "' +
                                m.id +
                                '" (see PATTERNS)',
                        );
    }
    for (const [name, t] of Object.entries(BULLET_TYPES)) {
        const type = { ...BULLET_DEFAULTS, ...t };
        if (!PATHS[type.path])
            fail(
                'bullet type "' + name + '": unknown path "' + type.path + '"',
            );
        for (const p of type.paces)
            if (!PACES[p])
                fail('bullet type "' + name + '": unknown pace "' + p + '"');
    }
    for (const e of RANDOM_TEMPO)
        if (!PACES[e.pace]) fail('RANDOM_TEMPO: unknown pace "' + e.pace + '"');
}

/* ---- orb selection layout: a grid centered on the screen ---- */
function selectOrbPos(i) {
    const rows = Math.ceil(SELECT_ORBS.length / SEL_COLS);
    return {
        x: CX + ((i % SEL_COLS) - (SEL_COLS - 1) / 2) * SEL_GAP,
        y: H / 2 + (((i / SEL_COLS) | 0) - (rows - 1) / 2) * SEL_GAP,
    };
}
// The effect of the i-th selection orb (the colors stay in place, the effects rotate by a rule every time)
function selectEffect(i) {
    return selectMap[i];
}
// Open the orb selection and put the player at the start.
// random = false: the selection after form 1 (every color keeps its own effect, as before)
// random = true: after form 2 and later. Not random any more: the colours are numbered in the order of SELECT_ORBS
// (橙1 赤2 青3 緑4 紫5). The colour that fell last before the boss was beaten comes first, then the others in the
// same order (wrapping around). The effects of that list are put on the 1st, 2nd, ... 5th orb (橙, 赤, 青, 緑, 紫 position).
// Example: last colour = 青 -> 橙の位置=青の効果, 赤=緑の効果, 青=紫の効果, 緑=橙の効果, 紫=赤の効果
// Example: last colour = 紫 -> 橙の位置=紫の効果, 赤=橙の効果, 青=赤の効果, 緑=青の効果, 紫=緑の効果
function enterSelect(random = true) {
    selectRandom = random;
    selectMap = [...SELECT_ORBS];
    if (random) {
        const n = SELECT_ORBS.length;
        const k = Math.max(0, SELECT_ORBS.indexOf(lastOrbColor)); // no colour has fallen yet ->橙 (no change)
        for (let i = 0; i < n; i++) selectMap[i] = SELECT_ORBS[(i + k) % n];
    }
    state = S.SELECT;
    player.x = PLAYER_START.x;
    player.y = PLAYER_START.y;
}
// Taking an orb on the selection screen (every selection): the "heal" effect only heals the player.
// Falling orbs do not use this, so a falling red orb keeps its full effect (player heal + boss heal + boss power up)
function takeSelectOrb(id) {
    if (id === "heal") {
        state = S.PLAY;
        player.hp = Math.min(playerMaxHp, player.hp + RED_PLAYER_HEAL);
        stock = Math.min(ABSORB_MAX_STOCK, stock + RED_STOCK_BONUS);
    } else takeOrb(id);
}

/* ---- input ---- */
const keys = {};

/* admin mode (Shift+@ to open) */
let adminOpen = false; // while true the game is paused and keys go to the panel

/* ---- pause (Esc / the tab being hidden). There is no on-screen pause button: it covered the reversed-controls countdown. ---- */
let paused = false; // true: the game is frozen and the pause menu is shown
let pauseTick = 0; // counts frames while paused (keeps the spectators' picture alive)
// the player can pause while fighting or choosing an orb (not while the AI plays: it has its own speed controls)
const canPause = () => !aiPlay && (state === S.PLAY || state === S.SELECT);
const pauseResumeBtn = () => ({ x: CX - 110, y: 280, w: 220, h: 50 });
const pauseQuitBtn = () => ({ x: CX - 110, y: 346, w: 220, h: 50 });
function setPaused(v) {
    v = !!v;
    if (v === paused || (v && !canPause())) return;
    paused = v;
    for (const k in keys) keys[k] = false; // no key stays "held" across the pause
    touch = null;
    fireBtnId = -1;
    absorbBtnId = -1;
    Sound.setPaused(v);
}
// quit from the pause menu: practice -> the form list, a real run -> the title screen (the run is abandoned)
function quitFromPause() {
    paused = false;
    Sound.setPaused(false);
    if (practice) exitPractice();
    else resetGame();
}
let adminAuthed = false; // stays true until the page is reloaded
let fullAdminAuthed = false;
let invincible = false; // admin: no damage
let attackMul = 1; // admin: damage of each player shot to the boss (slider)
let playerMaxHp = PLAYER_MAX_HP; // admin: max HP of the player (slider); also used by every heal

const adminEl = document.getElementById("admin");
const adminLogin = document.getElementById("admin-login");
const adminPanel = document.getElementById("admin-panel");
const adminPass = document.getElementById("admin-pass");
const adminMsg = document.getElementById("admin-msg");
const adminInv = document.getElementById("admin-inv");
const adminAtk = document.getElementById("admin-atk");
const adminAtkVal = document.getElementById("admin-atk-val");
const adminHp = document.getElementById("admin-hp");
const adminHpVal = document.getElementById("admin-hp-val");
const adminReset = document.getElementById("admin-reset");
const adminResetMsg = document.getElementById("admin-reset-msg");
let adminPassUsed = ""; // the password accepted at login (re-checked by the server on reset)
let resetArmed = false; // the reset button was pressed once and waits for the confirming press
let resetTimer = 0;

// JIS keyboard: Shift+@ gives "`". US keyboard: Shift+2 gives "@".
const isAdminShortcut = (e) => e.shiftKey && (e.key === "@" || e.key === "`");

function showAdminView() {
    adminLogin.hidden = adminAuthed;
    adminPanel.hidden = !adminAuthed;
    document.querySelectorAll(".full-admin-only").forEach((el) => { el.hidden = !fullAdminAuthed; });
    adminMsg.textContent = "";
    adminPass.value = "";
    adminInv.checked = invincible;
    syncAdminSliders();
    disarmReset();
    adminResetMsg.textContent = "";
    adminRlMsg.textContent = "";
    adminDelMsg.textContent = "";
    disarmDelete();
    if (fullAdminAuthed) loadDeleteList(); // the list of records that can be deleted one by one
    disarmRlReset();
    (adminAuthed ? adminInv : adminPass).focus();
}
function openAdmin() {
    adminOpen = true;
    for (const k in keys) delete keys[k]; // release held movement keys
    adminEl.hidden = false;
    showAdminView();
}
function closeAdmin() {
    adminOpen = false;
    adminEl.hidden = true;
    if (document.activeElement) document.activeElement.blur();
}
async function checkFullAdmin(pw) {
    // the server is the only place that knows the real admin password
    try {
        const res = await fetch(SCORE_API + "/api/scores/admin-check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: pw }),
        });
        return res.ok;
    } catch (e) {
        return false;
    }
}
async function tryAdminLogin() {
    const typed = adminPass.value;
    const mint = typed === ADMIN_PASSWORD;
    const full = !mint && typed !== "" && (await checkFullAdmin(typed));
    if (mint || full) {
        adminAuthed = true;
        fullAdminAuthed = full;
        adminPassUsed = typed;
        showAdminView();
    } else {
        adminMsg.textContent = "パスワードが違います";
        adminPass.value = "";
        adminPass.focus();
    }
}
adminPass.addEventListener("keydown", (e) => {
    if (e.key === "Enter") tryAdminLogin();
});
document.getElementById("admin-ok").addEventListener("click", tryAdminLogin);
// show the current slider values (attackMul / playerMaxHp) in the panel
function syncAdminSliders() {
    adminAtk.value = attackMul;
    adminAtkVal.textContent = attackMul;
    adminHp.value = playerMaxHp;
    adminHpVal.textContent = playerMaxHp;
}
// a run with a changed slider is not recorded in the ranking (same as invincible mode)
function markAdminIfChanged() {
    if (attackMul !== 1 || playerMaxHp !== PLAYER_MAX_HP) usedAdmin = true;
}
adminAtk.addEventListener("input", () => {
    attackMul = Number(adminAtk.value);
    adminAtkVal.textContent = attackMul;
    markAdminIfChanged();
});
adminHp.addEventListener("input", () => {
    playerMaxHp = Number(adminHp.value);
    adminHpVal.textContent = playerMaxHp;
    if (player) player.hp = playerMaxHp; // moving the slider also refills the HP
    markAdminIfChanged();
});
adminInv.addEventListener("change", () => {
    invincible = adminInv.checked;
    if (invincible) usedAdmin = true; // a run played with invincibility is not recorded
});
/* reset every ranking record: press twice (second press within 4 s) to confirm */
function disarmReset() {
    resetArmed = false;
    clearTimeout(resetTimer);
    adminReset.textContent = "全スコアボードをリセット";
    adminReset.disabled = false;
}
adminReset.addEventListener("click", async () => {
    if (!fullAdminAuthed) return;
    if (!resetArmed) {
        resetArmed = true;
        adminReset.textContent = "本当に全削除する？ もう一度押すと実行";
        adminResetMsg.textContent = "";
        resetTimer = setTimeout(disarmReset, 4000);
        return;
    }
    disarmReset();
    adminReset.disabled = true;
    adminResetMsg.textContent = "リセット中…";
    try {
        const res = await fetch(SCORE_API + "/api/scores/reset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: adminPassUsed }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
        boards = {
            hard: { rows: [], status: "ok", at: Date.now() },
            normal: { rows: [], status: "ok", at: Date.now() },
        };
        adminResetMsg.textContent = "全スコアを削除しました";
        delRows = []; // the list for deleting one record is empty now too
        renderDeleteList();
    } catch (err) {
        adminResetMsg.textContent =
            "リセットできませんでした（" + (err.message || "error") + "）";
    }
    adminReset.disabled = false;
});
/* delete ONE ranking record: pick the mode, then press 削除 twice (second press within 4 s) */
const adminDelMode = document.getElementById("admin-del-mode");
const adminDelList = document.getElementById("admin-del-list");
const adminDelMsg = document.getElementById("admin-del-msg");
let delRows = []; // the rows shown in the list (each has the server's id)
let delArmedId = null; // the record whose 削除 button was pressed once
let delTimer = 0;
function disarmDelete() {
    delArmedId = null;
    clearTimeout(delTimer);
}
function renderDeleteList() {
    adminDelList.textContent = "";
    if (!delRows.length) {
        const li = document.createElement("li");
        li.className = "empty";
        li.textContent = "記録がありません";
        adminDelList.appendChild(li);
        return;
    }
    delRows.forEach((r, i) => {
        const li = document.createElement("li");
        const rk = document.createElement("span");
        rk.className = "rk";
        rk.textContent = i + 1;
        const nm = document.createElement("span");
        nm.className = "nm";
        nm.textContent = r.name; // textContent: a name can never be read as HTML
        const sc = document.createElement("span");
        sc.className = "sc";
        sc.textContent = fmtScore(r.score);
        const btn = document.createElement("button");
        btn.textContent = delArmedId === r.id ? "本当に？" : "削除";
        btn.addEventListener("click", () => onDeleteClick(r));
        li.append(rk, nm, sc, btn);
        adminDelList.appendChild(li);
    });
}
async function loadDeleteList() {
    if (!fullAdminAuthed || !SCORE_ENABLED) return;
    disarmDelete();
    adminDelMsg.textContent = "読み込み中…";
    try {
        const res = await fetch(
            SCORE_API + "/api/scores?mode=" + adminDelMode.value,
        );
        if (!res.ok) throw new Error("HTTP " + res.status);
        delRows = (await res.json()).scores;
        renderDeleteList();
        adminDelMsg.textContent = "";
    } catch (err) {
        adminDelMsg.textContent =
            "一覧を読み込めませんでした（" + (err.message || "error") + "）";
    }
}
async function onDeleteClick(row) {
    if (delArmedId !== row.id) {
        // first press: ask again; it is disarmed after 4 s
        delArmedId = row.id;
        clearTimeout(delTimer);
        delTimer = setTimeout(() => {
            disarmDelete();
            renderDeleteList();
        }, 4000);
        renderDeleteList();
        return;
    }
    disarmDelete();
    const mode = adminDelMode.value;
    adminDelMsg.textContent = "削除中…";
    try {
        const res = await fetch(SCORE_API + "/api/scores/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: adminPassUsed, mode, id: row.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
        delRows = data.scores;
        boards[mode] = { rows: data.scores, status: "ok", at: Date.now() }; // the title screen ranking too
        renderDeleteList();
        adminDelMsg.textContent = data.deleted
            ? "削除しました"
            : "すでに削除されていました";
    } catch (err) {
        renderDeleteList();
        adminDelMsg.textContent =
            "削除できませんでした（" + (err.message || "error") + "）";
    }
}
adminDelMode.addEventListener("change", loadDeleteList);

/* reset what the RLモード boss AI has learned (this browser + the shared one on the server): press twice (second press within 4 s) */
const adminRlReset = document.getElementById("admin-rl-reset");
const adminRlMsg = document.getElementById("admin-rl-msg");
let rlResetArmed = false;
let rlResetTimer = 0;
const RL_RESET_LABEL = "ボスAI(RLモード)の学習をリセット";
function disarmRlReset() {
    rlResetArmed = false;
    clearTimeout(rlResetTimer);
    adminRlReset.textContent = RL_RESET_LABEL;
}
adminRlReset.addEventListener("click", () => {
    if (!fullAdminAuthed) return;
    if (!rlResetArmed) {
        rlResetArmed = true;
        adminRlReset.textContent = "本当にリセットする？ もう一度押すと実行";
        adminRlMsg.textContent = "";
        rlResetTimer = setTimeout(disarmRlReset, 4000);
        return;
    }
    disarmRlReset();
    RL.clear();
    adminRlMsg.textContent = "リセット中…";
    // the boss AI that everybody teaches lives on the server: reset that one too
    fetch(SCORE_API + "/api/rl/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: adminPassUsed }),
    })
        .then((res) => {
            if (!res.ok) throw new Error("HTTP " + res.status);
            adminRlMsg.textContent = "ボスAIの学習をリセットしました（全員共通のぶんも）";
        })
        .catch(() => {
            adminRlMsg.textContent = "このブラウザのぶんはリセットしました（サーバー側は失敗、またはサーバーなし）";
        });
});
adminEl
    .querySelectorAll("[data-close]")
    .forEach((b) => b.addEventListener("click", closeAdmin));

/* ---- scoreboard (talks to server.js) ---- */
const scoreEl = document.getElementById("score");
const scoreResult = document.getElementById("score-result");
const scoreName = document.getElementById("score-name");
const scoreMsg = document.getElementById("score-msg");
const scoreOk = document.getElementById("score-ok");
const scoreSkip = document.getElementById("score-skip");
scoreName.maxLength = SCORE_NAME_MAX;

// One ranking per mode (hard = 理不尽, normal = 通常). status: loading / ok / error
const newBoard = () => ({ rows: [], status: "loading", at: 0 });
let boards = { hard: newBoard(), normal: newBoard() };
let boardMode = "hard"; // the ranking shown on the title screen
function setBoard(mode) {
    boardMode = mode;
    fetchScores(false, mode); // load it if it is not loaded yet
}
const fmtScore = (n) => n.toLocaleString("en-US"); // 12345 -> "12,345"

// 83700 ms -> "1:23.7"
function fmtTime(ms) {
    const t = Math.floor(ms / 100);
    return (
        Math.floor(t / 600) +
        ":" +
        String(Math.floor((t % 600) / 10)).padStart(2, "0") +
        "." +
        (t % 10)
    );
}

async function fetchScores(force = false, mode = boardMode) {
    if (!SCORE_ENABLED) return;
    const now = Date.now();
    if (!force && now - boards[mode].at < SCORE_REFETCH_MIN_MS) return;
    boards[mode].at = now;
    try {
        const res = await fetch(SCORE_API + "/api/scores?mode=" + mode);
        if (!res.ok) throw new Error("HTTP " + res.status);
        const data = await res.json();
        boards[mode] = { rows: data.scores, status: "ok", at: now };
    } catch (_) {
        boards[mode].status = "error";
    }
}

// Called when a real game over / real CLEAR happens
function finishRun(cleared) {
    habitSave(); // the boss keeps what it learned
    if (cleared && !practice && !aiPlay) {
        loseStreak = 0; // the boss's "また君だ" lines start over after a win
        prevSurviveFrames = null;
    }
    lastRun = {
        mode: gameMode.id,
        form: phase + 1,
        cleared,
        formMs: Math.round(formFrames * STEP_MS),
        totalMs: Math.round(runFrames * STEP_MS),
        splits: [...formSplits],
        hp: cleared ? Math.max(0, player.hp) : 0, // only a CLEAR keeps its HP
        rank: 0,
    };
    // the score (see scoring.js); a practice run has no score because it skips the earlier forms
    if (gameMode.rl) RL.save(); // keep what the boss AI learned in this run
    if (!practice && Scoring.MODES[lastRun.mode]) {
        lastRun.parts = Scoring.compute(lastRun.mode, lastRun);
        lastRun.score = lastRun.parts.total;
    }
    if (practice || aiPlay || !SCORE_ENABLED || usedAdmin || !gameMode.ranked) return; // practice and the AI's runs are never recorded
    const token = ++runToken;
    setTimeout(() => {
        if (token === runToken && (state === S.OVER || state === S.WIN))
            openScore();
    }, SCORE_PROMPT_DELAY_MS);
}

function openScore() {
    scoreOpen = true;
    for (const k in keys) delete keys[k]; // release held movement keys
    const pt = lastRun.parts;
    scoreResult.textContent =
        gameMode.label +
        "\n" +
        (lastRun.cleared
            ? "CLEAR！ タイム " +
              fmtTime(lastRun.totalMs) +
              "　残り体力 " +
              lastRun.hp
            : "第" +
              FORM_NAMES[lastRun.form - 1] +
              "形態 " +
              fmtTime(lastRun.formMs) +
              "（生存 " +
              fmtTime(lastRun.totalMs) +
              "）") +
        "\nスコア " +
        fmtScore(lastRun.score) +
        "\n形態 " +
        fmtScore(pt.formPts) +
        " ＋ タイム " +
        fmtScore(pt.timePts) +
        (lastRun.cleared
            ? " ＋ クリア " + fmtScore(pt.clear) + " ＋ 体力 " + fmtScore(pt.hp)
            : " ＋ 生存 " + fmtScore(pt.survive));
    let saved = "";
    try {
        saved = localStorage.getItem(SCORE_NAME_KEY) || "";
    } catch (_) {}
    scoreName.value = saved;
    scoreMsg.textContent = "";
    scoreOk.disabled = false;
    scoreEl.hidden = false;
    scoreName.focus();
    scoreName.select();
}
function closeScore() {
    scoreOpen = false;
    scoreEl.hidden = true;
    if (document.activeElement) document.activeElement.blur();
}
async function submitScore() {
    if (!scoreOpen || scoreOk.disabled || !lastRun) return;
    const run = lastRun;
    const name = scoreName.value.trim().slice(0, SCORE_NAME_MAX);
    if (containsBadWordClient(name)) {
        scoreMsg.textContent = "その名前は使用できません。別の名前にしてください。";
        return;
    }
    scoreOk.disabled = true;
    scoreMsg.textContent = "送信中…";
    try {
        const res = await fetch(SCORE_API + "/api/scores", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                mode: run.mode,
                name,
                form: run.form,
                cleared: run.cleared,
                formMs: run.formMs,
                totalMs: run.totalMs,
                splits: run.splits,
                hp: run.hp,
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
        run.rank = data.rank;
        run.score = data.score; // the server's score is the official one
        try {
            localStorage.setItem(SCORE_NAME_KEY, name);
        } catch (_) {}
        boards[run.mode] = { rows: data.scores, status: "ok", at: Date.now() };
        boardMode = run.mode; // the title screen shows the ranking you just entered
        closeScore();
    } catch (err) {
        const msg = err.message || "error";
        scoreMsg.textContent = msg === "inappropriate name"
            ? "その名前は使用できません。別の名前にしてください。"
            : "送信できませんでした（" + msg + "）";
        scoreOk.disabled = false;
    }
}
scoreOk.addEventListener("click", submitScore);
scoreSkip.addEventListener("click", closeScore);
scoreName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitScore();
});

/* ---------- クライアント側 不適切ワードフィルター ---------- */
// サーバー側と同じロジックで送信前にチェック（即時フィードバック用）
const CLIENT_BAD_WORDS = [
    // 日本語
    "うんこ","うんち","ちんこ","ちんぽ","まんこ","おっぱい","せっくす","えっち",
    "ちくび","きんたま","おちんちん","むけちん","しこ","おなに","ふぇら",
    "くそ","ばか","あほ","しね","死ね","殺す","ころす","きもい",
    "クソ","バカ","アホ","キモい","ウンコ","ウンチ","チンコ","チンポ","マンコ",
    "オッパイ","セックス","エッチ","チクビ","キンタマ","オチンチン","オナニ","フェラ",
    "ちんちん","まんちん","おまんこ","ちんぽこ",
    // 英語
    "fuck","shit","ass","bitch","bastard","damn","cunt","dick","cock",
    "pussy","nigger","nigga","faggot","retard","whore","slut",
    "penis","vagina","anus","boob","tit","porn","sex","nude",
    "kill","die","rape","racist",
];
function normalizeNameClient(str) {
    return str
        .toLowerCase()
        .replace(/[\s\-_・]/g, "")
        .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) =>
            String.fromCharCode(c.charCodeAt(0) - 0xfee0),
        )
        .replace(/[ぁ-ん]/g, (c) =>
            String.fromCharCode(c.charCodeAt(0) + 0x60),
        );
}
function containsBadWordClient(name) {
    const n = normalizeNameClient(name);
    return CLIENT_BAD_WORDS.some((w) => n.includes(normalizeNameClient(w)));
}
// 入力中にリアルタイムでメッセージを表示
scoreName.addEventListener("input", () => {
    const v = scoreName.value.trim();
    if (v && containsBadWordClient(v)) {
        scoreMsg.textContent = "その名前は使用できません";
        scoreMsg.style.color = "#f66";
    } else {
        if (scoreMsg.textContent === "その名前は使用できません") {
            scoreMsg.textContent = "";
            scoreMsg.style.color = "";
        }
    }
});

/* fullscreen */
function enterFullscreen() {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req && !document.fullscreenElement) {
        try {
            Promise.resolve(req.call(el)).catch(() => {});
        } catch (_) {}
    }
}
function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else enterFullscreen();
}

// Gag state. Step 0: the "やりました！" button. Then GAG_CONFIRMS.length confirmations, each with
// "はい" / "いいえ" (their places swap at random). "いいえ" goes back to the gag (step 0).
function rollGagSwap() {
    gagSwap = Math.random() < GAG_SWAP_CHANCE;
}
function pressGagAnswer(yes) {
    if (gagLock > 0) return;
    gagLock = GAG_LOCK_FRAMES;
    Sound.se("decide");
    if (gagStep === 0) {
        gagStep = 1; // "やりました！"
        rollGagSwap();
    } else if (!yes) {
        gagStep = 0; // "いいえ": do it again
    } else if (gagStep < GAG_CONFIRMS.length) {
        gagStep++;
        rollGagSwap();
    } else state = S.PLAY;
}
// Enter / Space only press "やりました！" (step 0); the confirmations need the real buttons or the arrow keys
function pressGagDone() {
    if (gagStep === 0) pressGagAnswer(true);
}

/* ---- settings screen: the player sets the volumes here (saved by audio.js) ---- */
let setIdx = 0; // highlighted row (0 BGM, 1 SE, 2 mute, 3 back)
let setDrag = -1; // slider being dragged (-1 = none)
let setPrevAt = 0; // last time the test sound was played
const SET_STEP = 0.05;
function openSettings() {
    setIdx = 0;
    state = S.SETTINGS;
}
// i: 0 = BGM, 1 = sound effects. v: 0..1 (rounded to 5 %)
function setSlider(i, v) {
    v = Math.round(Math.max(0, Math.min(1, v)) / SET_STEP) / (1 / SET_STEP); // 5 % steps (no float noise)
    const key = i === 0 ? "bgm" : "se";
    if (Math.abs(Sound.getVolume()[key] - v) < 1e-6) return;
    if (Sound.isMuted()) Sound.setMuted(false); // moving a slider while muted would otherwise be silent
    Sound.setVolume({ [key]: v });
    const now = Date.now();
    if (i === 1 && now - setPrevAt > 120) {
        setPrevAt = now;
        Sound.preview(); // let the player hear the new sound effect volume (BGM is already playing)
    }
}
const setStepBy = (i, d) => setSlider(i, Sound.getVolume()[i === 0 ? "bgm" : "se"] + d);
function sliderAt(p) {
    for (let i = 0; i < 2; i++) {
        const t = setTrack(i);
        if (inButton(p, { x: t.x - 12, y: t.y - 18, w: t.w + 24, h: t.h + 36 })) return i;
    }
    return -1;
}
function dragSlider(i, p) {
    const t = setTrack(i);
    setSlider(i, (p.x - t.x) / t.w);
}
function settingsPress() {
    if (setIdx === 2) Sound.toggleMute();
    else if (setIdx === 3) state = S.TITLE;
}
function onSettingsKey(e) {
    const k = e.key.toLowerCase();
    if (k === "escape") state = S.TITLE;
    if (!e.repeat) {
        if (k === "w" || k === "arrowup") setIdx = (setIdx + 3) % 4;
        if (k === "s" || k === "arrowdown") setIdx = (setIdx + 1) % 4;
    }
    if (setIdx < 2) {
        // held keys keep adjusting
        if (k === "a" || k === "arrowleft") setStepBy(setIdx, -SET_STEP);
        if (k === "d" || k === "arrowright") setStepBy(setIdx, SET_STEP);
    } else if (!e.repeat && (k === "a" || k === "d" || k === "arrowleft" || k === "arrowright")) {
        if (setIdx === 2) Sound.toggleMute();
    }
}

// Enter / Space / click: "go to the next screen"
function advance() {
    if (aiPlay && state !== S.TITLE && state !== S.MODE && state !== S.PRACT && state !== S.SETTINGS) {
        aiCycleSpeed(); // while the AI plays: Space / Enter / tap changes the playback speed
        return;
    }
    if (state === S.TITLE) enterFullscreen(); // go fullscreen when the game starts
    if (state === S.GAG)
        pressGagDone(); // Enter only presses "やりました！"; the confirmations need the buttons / arrow keys
    else if (state === S.TITLE) state = S.MODE;
    else if (state === S.MODE) chooseMode(modeIdx);
    else if (state === S.PRACT) startPractice();
    else if (state === S.SETTINGS) settingsPress();
    else if (state === S.OVER || state === S.WIN)
        practice ? startPractice() : resetGame();
}

function canvasPoint(e) {
    const r = canvas.getBoundingClientRect();
    return {
        x: ((e.clientX - r.left) * W) / r.width,
        y: ((e.clientY - r.top) * H) / r.height,
    };
}
const inButton = (p, b) =>
    p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;

// Any key that is not a movement key: only the secret key heals (once)
function onOtherKey(e) {
    if (aiPlay) return; // the AI is playing: a human key press must not heal it
    if (gameMode.uniform) return; // いろんな攻撃: no secret-key heal (the HP is the same for every attack)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const IGNORED_KEYS = [
        "w",
        "a",
        "s",
        "d",
        "f",
        "arrowup",
        "arrowdown",
        "arrowleft",
        "arrowright",
        "enter",
        " ",
        "shift",
        "control",
        "alt",
        "meta",
        "tab",
        "escape",
        "capslock",
    ];
    const key = e.key.toLowerCase();
    if (IGNORED_KEYS.includes(key)) return;
    let note = "";
    if (state === S.PLAY) {
        if (key !== secretKey) {
            note = " → ハズレ";
        } else if (keyHealUsed) {
            note = " → 使用済み";
        } else {
            keyHealUsed = true;
            Sound.se("heal");
            player.hp = Math.min(playerMaxHp, player.hp + KEY_HEAL);
            speedMul += KEY_BOSS_BUFF;
            note = " → 回復! ボス強化";
        }
    }
    keyDebug = { text: "押されたキー: " + e.key + note, t: KEY_DEBUG_FRAMES };
}

window.addEventListener("keydown", (e) => {
    if (window.Coop && window.Coop.isOpen()) return; // 協力画面(coop.js)が開いている間は、キーはそちらのもの
    if (scoreOpen) {
        if (e.key === "Escape") closeScore();
        return; // keys belong to the name entry while it is open
    }
    if (adminOpen) {
        if (e.key === "Escape") closeAdmin();
        return; // keys belong to the panel while it is open
    }
    if (isAdminShortcut(e)) {
        e.preventDefault();
        openAdmin();
        return;
    }
    if (e.key === "-") {
        // "-" mutes / unmutes (not a letter or digit, so it is never the secret key)
        if (!e.repeat) Sound.toggleMute();
        return;
    }
    if (!e.repeat && !aiPlay) {
        const pk = e.key.toLowerCase();
        if (paused) {
            if (pk === "escape" || pk === "enter") {
                e.preventDefault();
                setPaused(false);
            } else if (pk === "q") quitFromPause();
            return; // every other key is ignored while paused (so it cannot be taken as a secret-key guess)
        }
        if (pk === "escape" && canPause()) {
            // （Space はポーズではなく吸収ボタンになった）
            setPaused(true);
            return;
        }
    }
    if (paused) return; // (key repeat)
    keys[e.key.toLowerCase()] = true;
    if (state === S.GAG && gagStep >= 1 && !e.repeat) {
        // confirmations: the left / right arrow (or A / D) presses the button on that side
        const k = e.key.toLowerCase();
        const yesSide = gagSwap ? 1 : 0;
        if (k === "a" || k === "arrowleft") pressGagAnswer(yesSide === 0);
        if (k === "d" || k === "arrowright") pressGagAnswer(yesSide === 1);
    }
    if (
        state === S.TITLE &&
        !e.repeat &&
        e.key.toLowerCase() === "v" &&
        Net.available() &&
        Net.online !== null
    )
        openWatchList();
    if (state === S.WLIST && e.key === "Escape") state = S.TITLE;
    if (state === S.WATCH && e.key === "Escape") openWatchList();
    if (state === S.WATCH && !e.repeat && ["1", "2", "3"].includes(e.key)) sendMeddle(+e.key - 1);
    if (state === S.TITLE && SCORE_ENABLED && !e.repeat) {
        const k = e.key.toLowerCase();
        // A / D / arrows / Tab: switch between the two rankings
        if (
            k === "a" ||
            k === "d" ||
            k === "arrowleft" ||
            k === "arrowright" ||
            k === "tab"
        ) {
            e.preventDefault();
            setBoard(boardMode === "hard" ? "normal" : "hard");
        }
    }
    if (state === S.TITLE && !e.repeat && e.key.toLowerCase() === "p") aiOpen();
    if (aiPlay && e.key === "Escape") {
        if (state === S.MODE) aiSetPlay(false); // (the mode screen itself goes back to the title)
        else if (state !== S.PRACT) aiExit(); // Esc while the AI plays: end it
    }
    if (state === S.TITLE && !e.repeat && e.key.toLowerCase() === "o")
        openSettings();
    if (state === S.SETTINGS) onSettingsKey(e);
    if (state === S.MODE && !e.repeat) {
        const k = e.key.toLowerCase();
        if (k === "w" || k === "arrowup")
            modeIdx = (modeIdx + MODE_MENU.length - 1) % MODE_MENU.length;
        if (k === "s" || k === "arrowdown")
            modeIdx = (modeIdx + 1) % MODE_MENU.length;
        if (k === "escape") state = S.TITLE;
    }
    if (state === S.PRACT && !e.repeat) {
        const k = e.key.toLowerCase();
        const n = () => PRACT_MODES[practMode].bossHp.length;
        if (k === "a" || k === "arrowleft")
            practMode = (practMode + PRACT_MODES.length - 1) % PRACT_MODES.length;
        if (k === "d" || k === "arrowright")
            practMode = (practMode + 1) % PRACT_MODES.length;
        if (k === "w" || k === "arrowup")
            practForm = (practForm + n() - 1) % n();
        if (k === "s" || k === "arrowdown") practForm = (practForm + 1) % n();
        practFit();
        if (k === "escape") state = S.MODE;
    } else if (practice && e.key === "Escape") {
        exitPractice(); // Esc while practicing: back to the form list
    }
    if (!e.repeat) {
        if (e.key.toLowerCase() === "f") toggleFullscreen();
        onOtherKey(e);
    }
    if (e.key.startsWith("Arrow")) e.preventDefault();
    if (e.key === "Enter" || e.key === " ") {
        advance();
        e.preventDefault();
    }
});
window.addEventListener("coop:close", () => {
    state = S.MODE; // 協力画面を閉じたら、モード選択に戻る
});
window.addEventListener("keyup", (e) => {
    keys[e.key.toLowerCase()] = false;
});

canvas.addEventListener("click", (e) => {
    const p = canvasPoint(e);
    if (paused) {
        if (inButton(p, pauseResumeBtn())) setPaused(false);
        else if (inButton(p, pauseQuitBtn())) quitFromPause();
        return;
    }
    if (state === S.SELECT) {
        const i = SELECT_ORBS.findIndex((_, n) => {
            const q = selectOrbPos(n);
            return Math.hypot(q.x - p.x, q.y - p.y) <= 36;
        });
        if (i >= 0) {
            const q = selectOrbPos(i);
            orbFx(q.x, q.y, ORBS[selectEffect(i)].color);
            takeSelectOrb(selectEffect(i));
        }
    } else if (state === S.FAKE) {
        // pressing the fake RESTART button does NOT restart the run any more: it ends the fake game over right away
        if (inButton(p, BTN_FAKE_RESTART)) resetGame(); // update() then returns to the game (with the invincibility)
    } else if (state === S.GAG) {
        if (gagStep === 0) {
            if (inButton(p, BTN_GAG_DONE)) pressGagAnswer(true);
        } else {
            const yesSide = gagSwap ? 1 : 0;
            [0, 1].forEach((side) => {
                if (inButton(p, gagBtn(side))) pressGagAnswer(side === yesSide);
            });
        }
    } else if (state === S.MODE) {
        MODE_MENU.forEach((_, i) => {
            if (inButton(p, modeBtn(i))) chooseMode(i);
        });
        if (inButton(p, modeBack())) {
            if (aiPlay) aiSetPlay(false);
            state = S.TITLE;
        }
    } else if (state === S.PRACT) {
        PRACT_MODES.forEach((_, i) => {
            if (inButton(p, practTab(i))) {
                practMode = i;
                practScroll = 0;
                practFit();
            }
        });
        if (practCanScroll()) {
            // the arrows move the shown part of the list by one row
            for (const dir of [-1, 1])
                if (inButton(p, practArrow(dir))) {
                    practScroll += dir;
                    practClampScroll();
                }
        }
        PRACT_MODES[practMode].bossHp.forEach((_, i) => {
            if (practRowShown(i) && inButton(p, practRow(i))) {
                practForm = i;
                startPractice();
            }
        });
        if (inButton(p, practBack())) state = S.MODE;
    } else if (state === S.SETTINGS) {
        // sliders are handled by the pointer events below
        if (inButton(p, watchBack())) state = S.TITLE;
        else if (inButton(p, setRow(2))) {
            setIdx = 2;
            Sound.toggleMute();
        }
    } else if (practice && (state === S.OVER || state === S.WIN)) {
        if (inButton(p, practRetryBtn())) startPractice();
        else if (inButton(p, practMenuBtn())) exitPractice();
    } else if (state === S.WLIST) {
        Net.list.slice(0, 8).forEach((r, i) => {
            if (inButton(p, watchRow(i))) startWatching(r.id);
        });
        if (inButton(p, watchBack())) state = S.TITLE;
    } else if (state === S.WATCH) {
        if (inButton(p, watchBack())) openWatchList();
        else {
            const i = MEDDLE_BUTTONS.findIndex((_, j) => inButton(p, meddleBtn(j)));
            if (i >= 0) sendMeddle(i);
        }
    } else if (state === S.TITLE && inButton(p, settingsBtn())) {
        openSettings();
    } else if (state === S.TITLE && inButton(p, aiBtn())) {
        aiOpen();
    } else if (state === S.TITLE && window.PaymentsShop && inButton(p, shopBtn())) {
        window.PaymentsShop.openCatalog(); // skins / 邪魔玉パス (shop.js)
    } else if (
        state === S.TITLE &&
        Net.available() &&
        Net.online !== null &&
        inButton(p, watchBtn())
    ) {
        openWatchList();
    } else if (
        state === S.TITLE &&
        SCORE_ENABLED &&
        RANKED_MODES.some((_, i) => inButton(p, boardTab(i)))
    ) {
        RANKED_MODES.forEach((m, i) => {
            if (inButton(p, boardTab(i))) setBoard(m.id); // switch the ranking (does not start the game)
        });
    } else {
        advance();
    }
});

canvas.addEventListener("pointermove", (e) => {
    if (state !== S.SELECT || e.pointerType !== "mouse") return;
    const p = canvasPoint(e);
    selectHover = SELECT_ORBS.findIndex((_, i) => {
        const q = selectOrbPos(i);
        return Math.hypot(q.x - p.x, q.y - p.y) <= 36;
    });
});

// touch: drag to move the player
let touch = null;
const clampPlayer = () => {
    player.x = Math.max(8, Math.min(W - 8, player.x));
    player.y = Math.max(8, Math.min(H - 8, player.y));
};
canvas.addEventListener("pointerdown", (e) => {
    // 画面の放出ボタン（マウスでも指でも）。押している間は撃ち返す。移動の指とは別に数える
    if (!aiPlay && !paused && state === S.PLAY) {
        const p = canvasPoint(e);
        if (!panelMode && inReleaseBtn(p)) {
            fireBtnId = e.pointerId;
            canvas.setPointerCapture(e.pointerId);
            return;
        }
        if (!panelMode && inAbsorbBtn(p)) {
            absorbBtnId = e.pointerId;
            canvas.setPointerCapture(e.pointerId);
            return;
        }
    }
    if (e.pointerType === "mouse") return;
    touch = { start: canvasPoint(e), px: player.x, py: player.y };
    canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
    if (aiPlay || !touch || (state !== S.PLAY && state !== S.SELECT)) return;
    const q = canvasPoint(e);
    const dir = invertTimer > 0 ? -1 : 1; // reversed while the orange orb is active
    player.x = touch.px + dir * (q.x - touch.start.x);
    player.y = touch.py + dir * (q.y - touch.start.y);
    clampPlayer();
});
const endTouch = (e) => {
    if (e && e.pointerId === fireBtnId) {
        fireBtnId = -1; // 放出ボタンの指が離れた（移動の指はそのまま）
        return;
    }
    if (e && e.pointerId === absorbBtnId) {
        absorbBtnId = -1;
        return;
    }
    touch = null;
};
canvas.addEventListener("pointerup", endTouch);
canvas.addEventListener("pointercancel", endTouch);
// settings: drag a volume slider (mouse and touch)
canvas.addEventListener("pointerdown", (e) => {
    if (state !== S.SETTINGS) return;
    const p = canvasPoint(e);
    const i = sliderAt(p);
    if (i < 0) return;
    setDrag = setIdx = i;
    canvas.setPointerCapture(e.pointerId);
    dragSlider(i, p);
});
canvas.addEventListener("pointermove", (e) => {
    if (setDrag >= 0 && state === S.SETTINGS) dragSlider(setDrag, canvasPoint(e));
});
const endSetDrag = () => {
    setDrag = -1;
};
canvas.addEventListener("pointerup", endSetDrag);
canvas.addEventListener("pointercancel", endSetDrag);

// practice screen: the mouse wheel scrolls a long list (いろんな攻撃)
canvas.addEventListener(
    "wheel",
    (e) => {
        if (state !== S.PRACT || !practCanScroll()) return;
        e.preventDefault();
        practScroll += e.deltaY > 0 ? 1 : -1;
        practClampScroll();
    },
    { passive: false },
);

/* ---- helpers used by the patterns ---- */
const aim = (x, y, target = player) => Math.atan2(target.y - y, target.x - x);
const aimFromBoss = () => aim(boss.x, boss.y);
const later = (frames, fn) => queue.push({ t: frames, f: fn });
const spawnOrb = (id) => {
    // never a burst of orbs: too soon after the last one, or too many on the screen -> this one is skipped
    if (frame - lastOrbSpawnFrame < ORB_MIN_GAP || orbs.length >= ORB_MAX_ON_SCREEN) return;
    lastOrbSpawnFrame = frame;
    if (SELECT_ORBS.includes(id)) lastOrbColor = id; // (the yellow orb is not one of the 5 colours)
    orbs.push({
        x: ORB_MARGIN_X + Math.random() * (W - ORB_MARGIN_X * 2),
        y: -10,
        id,
    });
};

// Roll a random extra tempo from RANDOM_TEMPO. Returns fields that can be passed to shoot().
function rollTempo() {
    let roll = Math.random();
    for (const e of RANDOM_TEMPO) {
        if (roll < e.chance)
            return {
                extraPace: e.pace,
                tempoAt: rand(...e.at),
                tempoLen: rand(...e.len),
            };
        roll -= e.chance;
    }
    return { extraPace: null, tempoAt: 0, tempoLen: 0 };
}

function shoot(type, x, y, angle, speed, opts = {}) {
    const preset = BULLET_TYPES[type];
    if (!preset)
        throw new Error(
            'Unknown bullet type "' + type + '" (see BULLET_TYPES)',
        );
    const base = { ...BULLET_DEFAULTS, ...preset };
    const v = speed * speedMul;
    const soft = opts.soft ?? SOFT_BULLET_TYPES.has(type);
    bullets.push({
        ...base,
        color: soft ? BULLET_COLOR_SOFT : BULLET_COLOR_HARD, // 色は「吸える / 吸えない」の2色に統一（種類ごとの色は使わない）
        ...(base.randomTempo
            ? rollTempo()
            : { extraPace: null, tempoAt: 0, tempoLen: 0 }),
        type, // the bullet type name (used by waitClear)
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        speed: v, // base speed (already multiplied by speedMul)
        age: 0, // frames since it appeared
        soft, // 吸収できる弾か（config.js の SOFT_BULLET_TYPES）
        ...opts, // per-shot overrides (r, color, path, accelX, tempo ...)
    });
}
function ring(type, x, y, count, speed, offset = 0, opts) {
    for (let i = 0; i < count; i++)
        shoot(type, x, y, offset + (i * 2 * PI) / count, speed, opts);
}
const bossShot = (type, angle, speed, opts) =>
    shoot(type, boss.x, boss.y + BOSS_MUZZLE_Y, angle, speed, opts);
const bossRing = (type, count, speed, offset, opts) =>
    ring(type, boss.x, boss.y + BOSS_MUZZLE_Y, count, speed, offset, opts);

function beam({ x, y, angle, turn = 0, warn = 240, dur, width, bounces = 0, follow = false, warnVis }) {
    beams.push({
        x,
        y,
        a: angle,
        da: turn,
        warn,
        dur,
        w: width,
        refl: bounces,
        fol: follow, // true: the warning line stays on the boss and is fixed the moment the beam is fired
        age: 0,
        warnVis: warnVis ?? warn,
    });
}

// A blast marker (used by the いろんな攻撃 patterns): a circle that warns for `delay` frames, then bursts
// (calls burst(h), which usually fires bullets) and hurts whoever is inside it for `life` more frames.
function hazard({ x, y, r, delay, life, burst }) {
    hazards.push({ x, y, r, delay, life, burst, age: 0, done: false });
}
function updateHazards() {
    hazards = hazards.filter((h) => {
        h.age++;
        if (!h.done && h.age >= h.delay) {
            h.done = true;
            if (h.burst) h.burst(h);
        }
        if (h.done && Math.hypot(h.x - player.x, h.y - player.y) < h.r)
            hurtPlayer();
        return h.age < h.delay + h.life;
    });
}

/* ---- beam geometry ---- */
// The beam is a polyline (it bounces off the side walls)
function beamPath(b) {
    let x = b.x,
        y = b.y,
        dx = Math.cos(b.a),
        dy = Math.sin(b.a);
    const path = [[x, y]];
    for (let i = 0; i <= b.refl; i++) {
        const tx = dx > 1e-6 ? (W - x) / dx : dx < -1e-6 ? -x / dx : 1e9;
        const ty = dy > 1e-6 ? (H - y) / dy : dy < -1e-6 ? -y / dy : 1e9;
        const t = Math.min(tx, ty);
        x += dx * t;
        y += dy * t;
        path.push([x, y]);
        if (ty <= tx) break; // hit the top/bottom: stop
        dx = -dx; // hit a side: bounce
    }
    return path;
}
function distToSegment(px, py, a, b) {
    const vx = b[0] - a[0],
        vy = b[1] - a[1];
    const len2 = vx * vx + vy * vy || 1;
    const t = Math.max(
        0,
        Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / len2),
    );
    return Math.hypot(px - a[0] - vx * t, py - a[1] - vy * t);
}

/* ---- effects ---- */
// a burst of n small squares flying out of (x, y)
function burstFx(x, y, color, n, speed, life) {
    if (!FX_ENABLED) return;
    for (let i = 0; i < n && fx.length < FX_MAX; i++) {
        const a = Math.random() * PI * 2;
        const s = speed * (0.4 + Math.random() * 0.6);
        fx.push({
            x,
            y,
            vx: Math.cos(a) * s,
            vy: Math.sin(a) * s,
            r: 2 + Math.random() * 2,
            life,
            max: life,
            color,
        });
    }
}
// a ring that grows by `grow` pixels while it fades out
function ringFx(x, y, color, grow, life) {
    if (!FX_ENABLED || fx.length >= FX_MAX) return;
    fx.push({
        ring: true,
        x,
        y,
        vx: 0,
        vy: 0,
        r: 6,
        grow,
        life,
        max: life,
        color,
    });
}
function updateFx() {
    let n = 0;
    for (const p of fx) {
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.92;
        p.vy *= 0.92;
        if (--p.life > 0) fx[n++] = p; // keep the living ones (in place, no new array)
    }
    fx.length = n;
    if (shake > 0) shake--;
    if (bossFlash > 0) bossFlash--;
}
function drawFx() {
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; // sparks and rings glow
    for (const p of fx) {
        ctx.globalAlpha = p.life / p.max;
        if (p.ring) {
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r + (1 - p.life / p.max) * p.grow, 0, PI * 2);
            ctx.stroke();
        } else {
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r);
        }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
}
const orbFx = (x, y, color) => {
    Sound.se("orb");
    ringFx(x, y, color, 26, 16);
    burstFx(x, y, color, 8, 2.5, 16);
};

/* ---- game logic ---- */
function takeOrb(id) {
    state = S.PLAY;
    ORBS[id].apply();
}

/* ---- GAME OVER taunt ----
 *  The lines and their tags are in config.js (GAMEOVER_TAUNTS). Here we look at how the run went,
 *  turn that into a set of active tags, and pick one line by weight. */
// how much an active tag raises the weight of a line (a line starts at 1)
const TAUNT_TAG_WEIGHT = {
    fake: 15, // the purple orb's fake game over was seen in this run
    instant: 6,
    f1: 6,
    deep: 4,
    last: 6,
    long: 4,
    bossHigh: 6,
    close: 8,
    still: 8,
    busy: 5,
    burst: 6,
    inverted: 8,
    rl: 3,
    again: 2,
    retry: 4,
    n2: 10, // "2回目の挑戦！" etc.: these lines are also favoured by the milestone rule in chooseGameOverTaunt()
    n3: 10,
    n5: 10,
    n10: 10,
    improved: 12,
    worse: 8,
};

// the situations that are true for the run that just ended
function tauntSituation() {
    const tags = new Set();
    const real = !practice && !aiPlay; // practice / AI runs do not count as attempts
    const secs = (runFrames * STEP_MS) / 1000;
    const last = formCount() - 1;
    const hits = runStats.hits;
    const hf = runStats.hitFrames;
    const bossRatio = boss.max > 0 ? Math.max(0, boss.hp) / boss.max : 1;
    const movingRatio = runFrames > 0 ? runStats.movingFrames / runFrames : 0;

    if (!gameMode.uniform) {
        // (いろんな攻撃: the attack number says nothing about how far the player got)
        if (phase === 0 && !detour) tags.add("f1");
        if (phase >= 2) tags.add("deep");
        if (phase === last) tags.add("last");
    }
    if (secs < 20) tags.add("instant");
    if (secs >= 120) tags.add("long");
    if (fakeCount > 0) tags.add("fake");
    if (bossRatio > 0.85) tags.add("bossHigh");
    if (bossRatio < 0.25) tags.add("close");
    if (secs >= 6 && movingRatio < 0.35) tags.add("still");
    if (hits >= 3 && movingRatio > 0.8) tags.add("busy");
    if (hits >= 3 && hf[hits - 1] - hf[hits - 3] <= 240) tags.add("burst"); // 3 hits within 4 seconds
    if (invertTimer > 0) tags.add("inverted");
    if (gameMode.rl) tags.add("rl");

    if (real) {
        loseStreak++;
        const n = loseStreak;
        if (n >= 2) tags.add("again");
        if (n >= 4) tags.add("retry");
        if ([2, 3, 5, 10].includes(n)) tags.add("n" + n);
        if (prevSurviveFrames !== null) {
            if (runFrames > prevSurviveFrames) tags.add("improved");
            else if (runFrames < prevSurviveFrames * 0.6) tags.add("worse");
        }
        prevSurviveFrames = runFrames;
    }
    return tags;
}

function chooseGameOverTaunt() {
    const tags = tauntSituation();
    const weighted = [];
    for (const [text, tagStr] of GAMEOVER_TAUNTS) {
        let weight = 1;
        let allowed = true;
        for (const raw of tagStr.split(/\s+/).filter(Boolean)) {
            const needed = raw[0] === "!"; // "!tag" = the line only fits while that situation is true
            const tag = needed ? raw.slice(1) : raw;
            if (tags.has(tag)) weight += TAUNT_TAG_WEIGHT[tag] || 0;
            else if (needed) allowed = false;
        }
        if (allowed) weighted.push({ text, weight, tagStr });
    }
    // not the same line again right away (unless there is nothing else)
    const fresh = weighted.filter((w) => !recentTaunts.includes(w.text));
    let pool = fresh.length ? fresh : weighted;
    // the 2nd / 3rd / 5th / 10th loss in a row: most of the time use that attempt's own line
    const milestone = [...tags].find((t) => /^n\d+$/.test(t));
    if (milestone && Math.random() < 0.6) {
        const own = pool.filter((w) => w.tagStr.split(/\s+/).includes("!" + milestone));
        if (own.length) pool = own;
    }
    if (!pool.length) return pick(TAUNTS); // (cannot happen: lines without tags always fit)
    let r = Math.random() * pool.reduce((sum, w) => sum + w.weight, 0);
    let chosen = pool[pool.length - 1];
    for (const w of pool) {
        r -= w.weight;
        if (r < 0) {
            chosen = w;
            break;
        }
    }
    recentTaunts.push(chosen.text);
    if (recentTaunts.length > 12) recentTaunts.shift();
    return chosen.text;
}

function hurtPlayer() {
    if (player.inv > 0 || invincible) return;
    Sound.se("hurt");
    // 第4形態の被ダメージはモードごとに決まる（MODES の form4DmgMul。通常モードだけ2倍）。
    // いろんな攻撃(uniform)は全部の攻撃で被ダメージ一律(1)なので、form4DmgMul を持たせない。
    const formDmg = fightForm() === 3 ? (gameMode.form4DmgMul ?? 1) : 1;
    player.hp -= formDmg * dmgMul;
    player.inv = HURT_INVINCIBLE_FRAMES;
    runStats.hits++;
    runStats.hitFrames.push(runFrames);
    if (gameMode.rl) RL.onHit(); // the boss AI learns from it (and takes a short break if it hits too often)
    burstFx(player.x, player.y, "#f66", 10, 3, 18);
    ringFx(player.x, player.y, "#f88", 24, 16);
    shake = FX_SHAKE_HURT;
    if (player.hp <= 0) {
        burstFx(player.x, player.y, "#fff", 14, 4, 30); // extra burst when it is the last hit
        ringFx(player.x, player.y, "#fff", 44, 28);
        state = S.OVER;
        tauntText = chooseGameOverTaunt();
        finishRun(false);
    }
}

function movePlayer() {
    if (aiPlay) {
        // the AI "presses" the keys (it knows about the reversed controls, so it just says where it wants to go)
        const sp = aiMove.slow ? PLAYER_SLOW_SPEED : PLAYER_SPEED;
        player.x += aiMove.dx * sp;
        player.y += aiMove.dy * sp;
        clampPlayer();
        return;
    }
    const speed =
        (keys.shift ? PLAYER_SLOW_SPEED : PLAYER_SPEED) *
        (invertTimer > 0 ? -1 : 1);
    if (keys.a || keys.arrowleft) player.x -= speed;
    if (keys.d || keys.arrowright) player.x += speed;
    if (keys.w || keys.arrowup) player.y -= speed;
    if (keys.s || keys.arrowdown) player.y += speed;
    clampPlayer();
}

// 吸収システム: 放出（撃ち返し）・雑魚・バリア。absorb.html の戦闘システムを移植したもの
function absorbReset() {
    stock = ABSORB_START_STOCK;
    absorbed = 0;
    absHint = true;
    fireBtnId = -1;
    absorbBtnId = -1;
    absEnergy = ABSORB_ENERGY_MAX;
    absLocked = false;
    absorbing = false;
    wasFull = false;
    ultFlash = 0;
    absorbNewForm();
}
// 形態が変わるとき（最初・ボス撃破・黄玉の寄り道）: 雑魚の波を最初からにする。ストックは持ち越す
function absorbNewForm() {
    shots = [];
    minions = [];
    waveNo = 0;
    absMsg = null;
    spawnWave();
}
function spawnWave() {
    waveNo++;
    const n = Math.min(ABSORB_MINION_MAX, 2 + waveNo);
    barrier = true;
    minions = [];
    for (let i = 0; i < n; i++) {
        const bx = 40 + ((W - 80) * (i + 0.5)) / n;
        const by = rand(190, 250);
        minions.push({ bx, by, x: bx, y: by, hp: ABSORB_MINION_HP, cd: rand(30, 90), ph: rand(0, 6.28), kind: (i + waveNo) % 3 }); // kind = 見た目だけ（art.js）
    }
    if (absHint) {
        absHint = false;
        absMsg = { text: IS_TOUCH ? "吸収ボタン: 吸う / 放出ボタン: 撃ち返す　満タンで奥義！" : "Space: 吸収 / Enter: 放出　満タンで奥義！", t: 260 };
    } else absMsg = { text: "第" + waveNo + "波：雑魚を倒してバリアを壊せ", t: 150 };
}
const releaseBtn = () => ({ x: W - 46, y: H - 58, r: 32 }); // 画面の放出ボタン（Enter キーでも撃ち返せる）
const absorbBtn = () => ({ x: W - 122, y: H - 58, r: 32 }); // 画面の吸収ボタン（Space キーでも吸収できる）
const inAbsorbBtn = (p) => {
    const b = absorbBtn();
    return Math.hypot(p.x - b.x, p.y - b.y) <= b.r + 10;
};
const inReleaseBtn = (p) => {
    const b = releaseBtn();
    return Math.hypot(p.x - b.x, p.y - b.y) <= b.r + 10;
};

function updateMinions() {
    for (const z of minions) {
        z.x = z.bx + Math.sin(frame / 50 + z.ph) * 50;
        z.y = z.by + Math.cos(frame / 70 + z.ph) * 18;
        if (--z.cd <= 0) {
            z.cd = rand(80, 130);
            const a = aim(z.x, z.y);
            const hard = Math.random() < 0.25; // 真ん中の 1 発だけ吸えない弾になることがある
            for (let i = -1; i <= 1; i++) shoot(hard && i === 0 ? "aHard" : "aSoft", z.x, z.y, a + i * 0.2, 2.8);
        }
    }
    const before = minions.length;
    minions = minions.filter((z) => {
        if (z.hp > 0) return true;
        burstFx(z.x, z.y, "#fb4", 10, 3, 18);
        ringFx(z.x, z.y, "#fff", 26, 14);
        return false;
    });
    if (barrier && before > 0 && minions.length === 0) {
        barrier = false;
        barrierT = ABSORB_BARRIER_OPEN_FRAMES;
        absMsg = { text: "バリア解除！ 溜めた弾でボスを撃て", t: 200 };
        ringFx(boss.x, boss.y, "#8ff5e0", ABSORB_BARRIER_R + 20, 22);
    } else if (!barrier && --barrierT <= 0) spawnWave();
    if (absMsg && --absMsg.t <= 0) absMsg = null;
}

// 吸収ゲージ: Space（画面の「吸収」ボタン）を押している間は減り、押していないと自動で溜まる。
// 空になると使えなくなり、ABSORB_ENERGY_UNLOCK まで溜まるとまた使える。AI は吸える弾が近いときだけ押す（ai.js）
// 色反転（緑玉）の間は、吸える / 吸えないが逆になる。弾の見た目・吸収・観戦画面はすべてこれで決める
const isSoft = (b) => (swapTimer > 0 ? !b.soft : b.soft);
const bulletColor = (b) => (isSoft(b) ? BULLET_COLOR_SOFT : BULLET_COLOR_HARD);
function updateAbsorbEnergy() {
    const want = aiPlay ? aiWantAbsorb : keys[" "] || absorbBtnId >= 0;
    if (absLocked && absEnergy >= ABSORB_ENERGY_MAX * ABSORB_ENERGY_UNLOCK) absLocked = false;
    absorbing = !!want && !absLocked && absEnergy > 0;
    if (absorbing) {
        absEnergy -= ABSORB_ENERGY_DRAIN;
        if (absEnergy <= 0) {
            absEnergy = 0;
            absLocked = true; // 今のフレームまでは吸える。次から使えない
        }
    } else absEnergy = Math.min(ABSORB_ENERGY_MAX, absEnergy + ABSORB_ENERGY_RECHARGE);
}

// 奥義: ストック満タンで放出すると、溜めた弾が全部いっぺんに扇状に飛び、1発ごとのダメージが ABSORB_ULT_MUL 倍になる。
// 雑魚は全滅するので、バリアも同時に消える
// 奥義の弾 1 発の倍率: 全弾の合計が「ボス最大HP x ABSORB_ULT_MAX_RATIO」を超えないようにする（ただし ABSORB_ULT_MIN_MUL は保つ）
function ultMul(n) {
    const base = Math.max(1, n) * ABSORB_SHOT_DAMAGE;
    const total = Math.max(base * ABSORB_ULT_MIN_MUL, Math.min(base * ABSORB_ULT_MUL, boss.max * ABSORB_ULT_MAX_RATIO));
    return total / base;
}
function fireUltimate() {
    const n = stock;
    stock = 0;
    wasFull = false;
    const mul = ultMul(n);
    for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) - 0.5 : 0; // -0.5 .. 0.5
        shots.push({
            x: player.x + t * 30,
            y: player.y - 12,
            vx: t * 8 + rand(-0.4, 0.4),
            vy: -6 - rand(0, 4),
            mul,
        });
    }
    for (const z of minions) z.hp = 0;
    ultFlash = 14;
    absMsg = { text: "奥義！", t: 80 };
    ringFx(player.x, player.y, "#fff", 90, 24);
    ringFx(player.x, player.y, "#ffd36b", 60, 20);
    burstFx(player.x, player.y, "#ffd36b", 24, 6, 26);
    Sound.se("clear");
}

function updateShots() {
    updateAbsorbEnergy();
    // 放出: ボタン（Enter / 画面のボタン）を押している間、ストックを撃ち返す。AI は奥義のとき・バリアが消えているときだけ撃つ（ai.js）
    const releasing = aiPlay ? aiWantRelease : keys.enter || fireBtnId >= 0;
    const isFull = stock >= ABSORB_MAX_STOCK;
    if (isFull && !wasFull) {
        absMsg = { text: "奥義 READY！ Enter で一気に放出", t: 180 };
        Sound.se("orb");
        ringFx(player.x, player.y, "#ffd36b", 50, 24);
    }
    wasFull = isFull;
    if (ultFlash > 0) ultFlash--;
    if (releasing && isFull) fireUltimate();
    else if (releasing && stock > 0 && frame % ABSORB_RELEASE_INTERVAL === 0) {
        const k = Math.min(ABSORB_RELEASE_PER, stock);
        stock -= k;
        if (frame % (ABSORB_RELEASE_INTERVAL * 2) === 0) Sound.se("shot");
        for (let i = 0; i < k; i++)
            shots.push({ x: player.x + (i ? 9 : -9), y: player.y - 12, vx: rand(-1.5, 1.5), vy: -9 });
    }
    shots = shots.filter((q) => {
        // いちばん近い雑魚を追う。雑魚がいなければボス
        let tg = boss;
        let bd = Infinity;
        for (const z of minions) {
            const d = Math.hypot(z.x - q.x, z.y - q.y);
            if (d < bd) {
                bd = d;
                tg = z;
            }
        }
        const want = Math.atan2(tg.y - q.y, tg.x - q.x);
        let ca = Math.atan2(q.vy, q.vx);
        const da = ((want - ca + PI * 3) % (PI * 2)) - PI;
        ca += Math.max(-ABSORB_SHOT_TURN, Math.min(ABSORB_SHOT_TURN, da));
        const v = Math.min(ABSORB_SHOT_SPEED, Math.hypot(q.vx, q.vy) + 0.5);
        q.vx = Math.cos(ca) * v;
        q.vy = Math.sin(ca) * v;
        q.x += q.vx;
        q.y += q.vy;
        for (const z of minions)
            if (Math.hypot(z.x - q.x, z.y - q.y) < 22) {
                z.hp--;
                burstFx(q.x, q.y, "#9ef", 2, 2.5, 8);
                return false;
            }
        if (Math.abs(q.x - boss.x) < BOSS_HIT_HALF_W && Math.abs(q.y - boss.y) < BOSS_HIT_HALF_H) {
            if (barrier) burstFx(q.x, q.y, "#8ff5e0", 1, 2, 6); // バリアに弾かれる（ダメージなし）
            else {
                // 管理画面の攻撃力スライダー・かすりの攻撃力アップも、撃ち返した弾のダメージに掛かる
                boss.hp -= ABSORB_SHOT_DAMAGE * (q.mul || 1) * attackMul * (grazePower > 0 ? GRAZE_POWER_MUL : 1);
                bossFlash = 3;
                if (frame % 4 === 0) Sound.se("bossHit");
                burstFx(q.x, q.y, "#9ef", 2, 2.5, 10);
            }
            return false;
        }
        return q.y > -30 && q.y < H + 30 && q.x > -30 && q.x < W + 30;
    });
    updateMinions();
}

function runPatterns() {
    const step = sequencesOf()[fightForm()][patIdx];
    for (const name of step) {
        const p = PATTERNS[name];
        if (patTime < p.duration) p.run(patTime);
    }
    patTime++;
    // A pattern with `waitClear` holds the next step until its bullets have left the screen
    const waiting = step.some((n) => {
        const type = PATTERNS[n].waitClear;
        return type && bullets.some((b) => b.type === type);
    });
    if (
        !waiting &&
        patTime >= Math.max(...step.map((n) => PATTERNS[n].duration))
    ) {
        patTime = 0;
        patIdx = (patIdx + 1) % sequencesOf()[fightForm()].length;
    }
}

function runQueue() {
    queue.forEach((q) => q.t--);
    const due = queue.filter((q) => q.t <= 0);
    queue = queue.filter((q) => q.t > 0);
    due.forEach((q) => q.f());
}

// The speed factor of a bullet: all of its paces multiplied together
function paceFactor(b) {
    let f = 1;
    for (const name of b.paces) f *= PACES[name](b);
    if (b.extraPace) f *= PACES[b.extraPace](b);
    return f;
}

function updateBullets() {
    bullets = bullets.filter((b) => {
        if (b.delay > 0) {
            b.delay--;
            return true;
        }
        PATHS[b.path](b); // trajectory: may change vx / vy
        const f = paceFactor(b); // pace: speed factor
        b.age++;
        b.x += b.vx * f;
        b.y += b.vy * f;
        const d = Math.hypot(b.x - player.x, b.y - player.y);
        if (isSoft(b) && absorbing && stock < ABSORB_MAX_STOCK && d < ABSORB_RADIUS) {
            // 吸収: Space を押している間だけ。弾は消えてストックになる（押していない / 満タンの間は吸えず、普通に当たる）
            stock++;
            absorbed++;
            burstFx(b.x, b.y, "#8ff5e0", 2, 2, 10);
            return false;
        }
        if (d < b.r + PLAYER_HIT_R) hurtPlayer();
        else if (!b.grazed && b.type !== "wall" && d < b.r + PLAYER_HIT_R + GRAZE_EXTRA_R) {
            b.grazed = true; // a bullet counts once
            addGraze(GRAZE_BULLET_PT);
        }
        return b.x > -20 && b.x < W + 20 && b.y > -20 && b.y < H + 20;
    });
}

function updateBeams() {
    beams = beams.filter((b) => {
        b.age++;
        if (b.fol && b.age <= b.warn) {
            b.x = boss.x; // the warning line sticks to the boss ...
            b.y = boss.y + BOSS_MUZZLE_Y; // ... and stops here when the beam comes out
        }
        b.a += b.da;
        if (b.age > b.warn && b.age <= b.warn + b.dur) {
            const path = beamPath(b);
            let near = false;
            let hit = false;
            for (let i = 0; i < path.length - 1; i++) {
                const d = distToSegment(player.x, player.y, path[i], path[i + 1]);
                const lim = b.w / 2 + PLAYER_HIT_R;
                if (d < lim) {
                    hit = true;
                    hurtPlayer();
                } else if (d < lim + GRAZE_EXTRA_R) near = true;
            }
            if (near && !hit) addGraze(GRAZE_BEAM_PT); // standing right next to a live beam
        }
        return b.age <= b.warn + b.dur;
    });
}

function updateOrbs() {
    orbs = orbs.filter((o) => {
        o.y += ORB_FALL_SPEED;
        if (Math.hypot(o.x - player.x, o.y - player.y) < ORB_PICK_R) {
            if (o.fake) {
                // a decoy sent by a viewer: a grey puff and nothing else
                burstFx(o.x, o.y, "#889", 8, 2.5, 16);
                saySpeech("偽物でしたｗ", 90);
                return false;
            }
            orbFx(o.x, o.y, ORBS[o.id].color);
            takeOrb(o.id);
            return false;
        }
        return o.y < H + 20;
    });
}

// Form changes when the boss is defeated
function checkBossDefeated() {
    if (boss.hp > 0 || state !== S.PLAY) return;
    // the boss goes down: two rings and a burst, plus a screen shake
    ringFx(boss.x, boss.y, "#fff", 50, 24);
    ringFx(boss.x, boss.y, "#fc3", 80, 32);
    burstFx(boss.x, boss.y, "#fc3", 26, 5, 34);
    shake = FX_SHAKE_DEFEAT;
    Sound.se("bossDefeat");
    bullets = [];
    beams = [];
    hazards = [];
    queue = [];
    orbs = [];
    patTime = 0;
    patIdx = 0;
    absorbNewForm(); // 次の形態: 雑魚の波を 1 波目から
    if (detour) {
        // the form 1 boss is beaten: go back to the form we came from, with the HP it had
        detour = false;
        boss.hp = detourSave.hp;
        boss.max = detourSave.max;
        patIdx = detourSave.patIdx;
        return;
    }
    formSplits[phase] = Math.round(runFrames * STEP_MS); // time at which this form was defeated
    // the form is over: the boss attack power from the red / green orbs goes back to normal
    if (dmgMul !== 1) ringFx(player.x, player.y, "#4df", 30, 20); // a small ring as the cue
    dmgMul = 1;
    if (practice || phase === formCount() - 1) {
        // practice: clearing the chosen form is the end
        state = S.WIN;
        finishRun(true);
    } else if (phase === formCount() - 2) {
        state = S.FCLEAR; // the fake "CLEAR" (before the last form)
        clearTimer = FCLEAR_FRAMES;
    } else {
        phase++;
        formFrames = 0;
        boss.hp = boss.max = bossHpOf(phase);
        enterSelect(phase !== 1); // every boss defeat is followed by the orb selection (form 1's is the original one)
    }
}

/* ============================================================================
 *  追加機能:  1. かすりゲージ   2. ボスが癖を覚える   3. 視聴者介入
 *  設定値は config.js（GRAZE_* / HABIT_* / MEDDLE_* / VIEWER_TAUNTS）
 * ========================================================================== */
let grazeGauge = 0; // 0 .. GRAZE_MAX
let grazePower = 0; // frames left of the attack-up (0 = off)
let speech = null; // the boss's speech bubble: { text, t } (t = frames left)
let darkTimer = 0; // frames of darkness left (a viewer sent it)
let lastMeddle = -1e9; // frame of the last viewer intervention that was applied
let habitHeat = habitLoad(); // frames the player stayed in each screen cell (HABIT_COLS x HABIT_ROWS)
let habitClock = 0; // frames of this run (used for the hunt timing)
let habitNext = HABIT_FIRST; // habitClock at which the boss may hunt your favourite spot next
let habitCount = 0; // hunts so far in this run (picks the line)
let meddleMsg = null; // watch screen: the small message after pressing a button

const HABIT_KEY = "iraira.beta.habit.v1";
function habitLoad() {
    try {
        const a = JSON.parse(localStorage.getItem(HABIT_KEY));
        if (Array.isArray(a) && a.length === HABIT_COLS * HABIT_ROWS && a.every(Number.isFinite)) return a;
    } catch (_) {}
    return Array(HABIT_COLS * HABIT_ROWS).fill(0);
}
function habitSave() {
    try {
        localStorage.setItem(HABIT_KEY, JSON.stringify(habitHeat.map((v) => Math.round(v * 10) / 10)));
    } catch (_) {}
}

// every new run: the gauge and effects start over, and what the boss remembers from before counts half
function betaReset() {
    grazeGauge = 0;
    grazePower = 0;
    speech = null;
    darkTimer = 0;
    lastMeddle = -1e9;
    habitHeat = habitHeat.map((v) => v * 0.5);
    habitClock = 0;
    habitNext = HABIT_FIRST;
    habitCount = 0;
}

/* ---- 1. graze: the gauge fills when you slip past bullets / beams; full = nearby bullets vanish + attack up ---- */
function addGraze(pt) {
    if (state !== S.PLAY || player.inv > 0) return; // no points while invincible (standing in bullets is not skill)
    runStats.grazes += pt;
    grazeGauge += pt;
    if (grazeGauge >= GRAZE_MAX) grazeBurst();
}
function grazeBurst() {
    grazeGauge = 0;
    grazePower = GRAZE_POWER_FRAMES;
    // the orange wall stays (the attack order depends on it); everything else close to you is erased
    bullets = bullets.filter(
        (b) => b.type === "wall" || Math.hypot(b.x - player.x, b.y - player.y) > GRAZE_BLAST_R,
    );
    ringFx(player.x, player.y, "#fd3", GRAZE_BLAST_R, 26);
    ringFx(player.x, player.y, "#fff", GRAZE_BLAST_R * 0.6, 18);
    burstFx(player.x, player.y, "#fd3", 16, 4, 24);
    Sound.se("decide");
}

/* ---- 2. habit: the boss learns where you like to stand, says so, and drops blast markers there ---- */
const habitCell = (x, y) =>
    Math.max(0, Math.min(HABIT_ROWS - 1, ((y / H) * HABIT_ROWS) | 0)) * HABIT_COLS +
    Math.max(0, Math.min(HABIT_COLS - 1, ((x / W) * HABIT_COLS) | 0));
const habitCenter = (i) => ({
    x: (((i % HABIT_COLS) + 0.5) * W) / HABIT_COLS,
    y: ((((i / HABIT_COLS) | 0) + 0.5) * H) / HABIT_ROWS,
});
// the cell you stay in most, or null while the boss has not seen enough / you do not favour one place
function habitFavorite() {
    let total = 0;
    let best = 0;
    let bi = 0;
    habitHeat.forEach((v, i) => {
        total += v;
        if (v > best) {
            best = v;
            bi = i;
        }
    });
    if (total < HABIT_MIN_TOTAL || best / total < HABIT_MIN_SHARE) return null;
    return bi;
}
function habitHunt() {
    // never on top of the orange wall or a live beam / blast: that was impossible to dodge before
    if (bullets.some((b) => b.type === "wall") || beams.length || hazards.length) {
        habitNext = habitClock + 90;
        return;
    }
    const cell = habitFavorite();
    if (cell === null) {
        habitNext = habitClock + 300;
        return;
    }
    const c = habitCenter(cell);
    const cw = W / HABIT_COLS;
    const ch = H / HABIT_ROWS;
    const name = HABIT_NAMES[(cell / HABIT_COLS) | 0][cell % HABIT_COLS];
    saySpeech(HABIT_LINES[habitCount++ % HABIT_LINES.length].replace("{n}", name), HABIT_SPEECH_FRAMES);
    const spots = [
        c,
        { x: c.x - cw * 0.28, y: c.y + (Math.random() - 0.5) * ch * 0.5 },
        { x: c.x + cw * 0.28, y: c.y + (Math.random() - 0.5) * ch * 0.5 },
    ];
    for (const q of spots) hazard({ x: q.x, y: q.y, r: 62, delay: HABIT_WARN, life: 20 });
    habitNext = habitClock + HABIT_INTERVAL;
}

/* ---- 3. viewers: a spectator pressed a button (net.js -> here). Only while this run is being broadcast ---- */
function meddleReceive(k, i) {
    if (!isBroadcasting() || state !== S.PLAY || paused || adminOpen) return;
    if (frame - lastMeddle < MEDDLE_PLAYER_GAP) return; // the server also limits this; this is the second lock
    if (k === "fake") {
        // decoy orbs that look like the real ones; picking one up does nothing
        for (let n = 0; n < MEDDLE_FAKE_ORBS; n++)
            orbs.push({
                x: ORB_MARGIN_X + Math.random() * (W - ORB_MARGIN_X * 2),
                y: -10 - n * 40,
                id: pick(SELECT_ORBS),
                fake: true,
            });
    } else if (k === "dark") darkTimer = MEDDLE_DARK_FRAMES;
    else if (k === "taunt")
        saySpeech(VIEWER_TAUNTS[Number.isInteger(i) ? Math.abs(i) % VIEWER_TAUNTS.length : 0], MEDDLE_SPEECH_FRAMES);
    else return;
    lastMeddle = frame;
}
if (typeof Net !== "undefined") Net.onMeddle = meddleReceive;

// watch screen (spectator side): three buttons at the bottom of the picture
const meddleBtn = (i) => {
    const bw = (W - 40) / 3;
    return { x: 20 + i * bw, y: H - 98, w: bw - 8, h: 34 };
};
function sendMeddle(i) {
    const s = Net.snap;
    if (!s || !s.mb || Net.endedAt) return; // only players of this build can receive it
    const wait = Net.meddleReadyAt - Date.now();
    if (wait > 0) {
        meddleMsg = { text: "あと" + Math.ceil(wait / 1000) + "秒", until: Date.now() + 1200 };
        return;
    }
    const k = MEDDLE_BUTTONS[i].k;
    Net.meddle(k, k === "taunt" ? (Math.random() * VIEWER_TAUNTS.length) | 0 : 0);
    meddleMsg = { text: MEDDLE_BUTTONS[i].label + "を送った！", until: Date.now() + 1500 };
}

function saySpeech(text, frames) {
    speech = { text, t: frames };
}

// called every battle frame from updatePlay()
function betaTick() {
    if (grazePower > 0) grazePower--;
    if (speech && --speech.t <= 0) speech = null;
    if (darkTimer > 0) darkTimer--;
    if (aiPlay) return; // the AI's moves do not teach the boss
    habitClock++;
    for (let i = 0; i < habitHeat.length; i++) habitHeat[i] *= HABIT_DECAY; // older stays fade away
    habitHeat[habitCell(player.x, player.y)] += 1;
    if (habitClock % 600 === 0) habitSave();
    if (!practice && habitClock >= habitNext && fightForm() >= HABIT_FROM_FORM) habitHunt();
}

/* ---- drawing for the three features ---- */
// speech bubble centred on x (used for the boss on your screen and on the spectators' screen)
function drawBubble(text, x, y) {
    const w = Math.min(W - 16, text.length * 14 + 28);
    ctx.fillStyle = "rgba(0,0,0,.72)";
    ctx.fillRect(x - w / 2, y - 20, w, 30);
    ctx.strokeStyle = "rgba(255,255,255,.8)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - w / 2, y - 20, w, 30);
    drawText(text, x, y, 14, "#fff");
}
// darkness: everything is covered except a circle around you
function drawDark() {
    if (darkTimer <= 0) return;
    const a = 0.92 * Math.min(1, darkTimer / 15, (MEDDLE_DARK_FRAMES - darkTimer + 1) / 8);
    const g = ctx.createRadialGradient(player.x, player.y, 40, player.x, player.y, 110);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0," + a + ")");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
}
function drawBetaHud() {
    // graze gauge above the hearts (while powered up it shows the time left instead)
    const gx = 10;
    const gy = H - 38;
    const gw = 110;
    const on = grazePower > 0;
    ctx.fillStyle = "#222";
    ctx.fillRect(gx, gy, gw, 6);
    ctx.fillStyle = on ? "#fd3" : "#6cf";
    ctx.fillRect(gx, gy, gw * (on ? grazePower / GRAZE_POWER_FRAMES : grazeGauge / GRAZE_MAX), 6);
    drawText(on ? "POWER UP " + Math.ceil(grazePower / 60) + "秒" : "かすり", gx, gy - 4, 11, on ? "#fd3" : "#8ac", "left");
    if (speech) drawBubble(speech.text, Math.max(60, Math.min(W - 60, boss.x)), boss.y + 56);
}
function drawMeddleButtons() {
    const s = Net.snap;
    if (!s || !s.mb || Net.endedAt) return;
    const wait = Math.max(0, Net.meddleReadyAt - Date.now());
    MEDDLE_BUTTONS.forEach((b, i) => {
        const r = meddleBtn(i);
        ctx.fillStyle = wait > 0 ? "#223" : "#2a3a66";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = wait > 0 ? "#445" : "#6af";
        ctx.lineWidth = 1;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
        drawText(b.label + (wait > 0 ? "" : " (" + (i + 1) + ")"), r.x + r.w / 2, r.y + 22, 14, wait > 0 ? "#667" : "#cde");
    });
    drawText(wait > 0 ? "クールダウン あと" + Math.ceil(wait / 1000) + "秒" : "ボタンで邪魔を入れる", CX, H - 104, 11, "#889");
    if (meddleMsg && Date.now() < meddleMsg.until) drawText(meddleMsg.text, CX, H - 128, 16, "#fc3");
}

function updatePlay() {
    runFrames++;
    formFrames++;
    const prevX = player.x;
    const prevY = player.y;
    movePlayer();
    if (player.x !== prevX || player.y !== prevY) runStats.movingFrames++;
    if (player.inv > 0) player.inv--;
    history.push({ x: player.x, y: player.y });
    if (history.length > HISTORY_FRAMES) history.shift();

    if (gameMode.rl)
        RL.moveBoss(); // RLモード: the AI moves the boss
    else
        boss.x =
            CX + Math.sin(frame / BOSS_MOVE_PERIOD) * BOSS_MOVE_AMP * (W / 480);

    // 第1形態から（ORB_DROP_FROM_FORM）: an orb falls at a fixed interval (fixed order, random position)
    if (
        phase >= ORB_DROP_FROM_FORM &&
        !gameMode.uniform && // いろんな攻撃: no orbs
        frame % ORB_DROP_INTERVAL === ORB_DROP_OFFSET
    )
        spawnOrb(
            ORB_ORDER_MAIN[
                ((frame / ORB_DROP_INTERVAL) | 0) % ORB_ORDER_MAIN.length
            ],
        );

    updateShots();
    if (gameMode.rl)
        RL.update(); // RLモード: the AI chooses the attacks (no fixed order)
    else runPatterns();
    runQueue();
    updateBullets();
    updateBeams();
    updateHazards();
    updateOrbs();
    betaTick(); // graze power-up, boss habit, viewer effects

    checkBossDefeated();
}

/* ---- audio (see audio.js): BGM follows the screen, menu / result sounds follow state changes ---- */
const AUDIO_MENU_STATES = [S.TITLE, S.MODE, S.PRACT, S.WLIST, S.WATCH, S.SETTINGS, S.OVER, S.WIN];
let audioPrev = null; // the state at the previous frame
let audioKey = ""; // menu cursor positions at the previous frame
// Which BGM to play now: names in priority order (the first one that exists is used). [] = silence
function sceneBgm() {
    switch (state) {
        case S.TITLE:
        case S.MODE:
        case S.PRACT:
        case S.WLIST:
        case S.SETTINGS: // keeps playing the title BGM so the BGM volume can be heard while it is changed
            return ["title"];
        case S.SELECT:
            return ["select", "play"];
        case S.PLAY:
        case S.GAG:
            if (gameMode.uniform) return ["form1", "play"]; // いろんな攻撃: the same BGM for every attack
            return ["form" + (fightForm() + 1), "play"]; // form1..form7, or play when that form has no BGM
        case S.FCLEAR: // the fake CLEAR
        case S.WIN:
            return ["win"];
        case S.OVER:
            return ["over"];
        default:
            return []; // FAKE (the fake game over) and WATCH are silent
    }
}
function audioTick() {
    const key = `${modeIdx}|${practMode}|${practForm}|${boardMode}|${setIdx}`;
    if (state !== audioPrev) {
        if (audioPrev !== null) {
            if (state === S.OVER) Sound.se("gameover");
            else if (state === S.WIN) Sound.se("clear");
            else if (state === S.FCLEAR) Sound.se("fclear");
            else if (state === S.FAKE) Sound.se("fake");
            else if (AUDIO_MENU_STATES.includes(audioPrev)) Sound.se("decide");
        }
        audioPrev = state;
    } else if (
        key !== audioKey &&
        (state === S.TITLE || state === S.MODE || state === S.PRACT || state === S.SETTINGS)
    )
        Sound.se("cursor");
    audioKey = key;
    Sound.bgm(...sceneBgm());
}

function update() {
    if (adminOpen) return; // paused while the admin panel is open
    if (paused) {
        // frozen: nothing moves. Spectators keep getting the (still) picture a few times a second so the player stays in the list
        if (++pauseTick % 20 === 0 && isBroadcasting()) Net.sendSnap(buildSnap());
        return;
    }
    frame++;
    pumpSpectate();
    updateFx();
    if (keyDebug.t > 0) keyDebug.t--;
    if (invertTimer > 0 && (state === S.PLAY || state === S.SELECT))
        invertTimer--;
    if (swapTimer > 0 && state === S.PLAY) swapTimer--;
    if (aiPlay) aiThink(); // the AI decides this frame's moves / button presses (ai.js)
    switch (state) {
        case S.SELECT:
            movePlayer();
            for (let i = 0; i < SELECT_ORBS.length; i++) {
                const o = selectOrbPos(i);
                if (Math.hypot(o.x - player.x, o.y - player.y) < SEL_PICK) {
                    orbFx(o.x, o.y, ORBS[selectEffect(i)].color);
                    takeSelectOrb(selectEffect(i));
                    break;
                }
            }
            break;
        case S.PLAY:
            updatePlay();
            break;
        case S.GAG:
            if (gagLock > 0) gagLock--;
            break;
        case S.FAKE:
            if (--fakeTimer <= 0) {
                state = S.PLAY;
                player.inv = FAKE_INV_FRAMES; // invincible when the fake game over ends
            }
            break;
        case S.FCLEAR:
            if (--clearTimer <= 0) {
                phase = formCount() - 1; // the last form
                formFrames = 0;
                boss.hp = boss.max = bossHpOf(phase);
                enterSelect(); // the selection before the last form too
            }
            break;
    }
    audioTick();
}

/* ---- live broadcast for spectators (see net.js / realtime.js) ---- */
const SNAP_EVERY = 3; // send the screen every 3 frames (20 times per second)
const isBroadcasting = () =>
    !practice &&
    !aiPlay && // the AI's play is not offered to spectators as a player
    (state === S.SELECT ||
        state === S.PLAY ||
        state === S.GAG ||
        state === S.FAKE ||
        state === S.FCLEAR);

// The whole screen of this player in a compact form (bullets are grouped by look: [color, r, faint, [x, y, x, y ...]])
function buildSnap() {
    const groups = new Map();
    for (const b of bullets) {
        const col = bulletColor(b);
        const key = col + "|" + b.r + "|" + (b.delay > 0 ? 1 : 0);
        let g = groups.get(key);
        if (!g) groups.set(key, (g = [col, b.r, b.delay > 0 ? 1 : 0, []]));
        if (g[3].length < 2000) g[3].push(Math.round(b.x), Math.round(b.y));
    }
    const pts = [];
    shots.forEach(
        (q) => pts.length < 200 && pts.push(Math.round(q.x), Math.round(q.y)),
    );
    return {
        w: W,
        m: gameMode.id,
        f: fightForm(),
        d: detour ? 1 : 0,
        k: state === S.FCLEAR ? 1 : 0,
        l: state === S.SELECT ? 1 : 0, // choosing a colour orb
        p: [
            Math.round(player.x),
            Math.round(player.y),
            player.inv % 6 < 3 ? 1 : 0,
            Math.max(0, player.hp),
            dmgMul >= 3 ? 2 : dmgMul > 1 ? 1 : 0,
        ],
        b: [
            Math.round(boss.x),
            Math.round(boss.y),
            Math.max(0, Math.round(boss.hp)),
            Math.round(boss.max),
        ],
        g: [...groups.values()],
        e: beams
            .filter((b) => b.age > b.warn || b.age <= b.warnVis)
            .map((b) => [
                b.w,
                b.age > b.warn ? 1 : 0,
                beamPath(b).flat().map(Math.round),
            ]),
        sh: pts,
        q: speech ? speech.text : "", // the boss's speech bubble
        dk: darkTimer > 0 ? 1 : 0, // darkness from a viewer
        mb: 1, // this build accepts viewer interventions (the watch screen shows the buttons)
        // on the selection screen the "orbs" are the choices (same positions as drawSelect)
        o:
            state === S.SELECT
                ? SELECT_ORBS.map((id, i) => {
                      const q = selectOrbPos(i);
                      return [Math.round(q.x), Math.round(q.y), id];
                  })
                : orbs.map((o) => [Math.round(o.x), Math.round(o.y), o.id]),
    };
}

// called every frame from update()
function pumpSpectate() {
    if (isBroadcasting()) {
        if (frame % SNAP_EVERY === 0) Net.sendSnap(buildSnap());
    } else Net.stopSending();
    if (state === S.WLIST && frame % 120 === 0) Net.requestList(); // keep the list fresh
    // the watched player stopped: show the message for a moment, then back to the list
    if (state === S.WATCH && Net.endedAt && Date.now() - Net.endedAt > 2500)
        openWatchList();
}

function openWatchList() {
    Net.unwatch();
    Net.requestList();
    state = S.WLIST;
}
function startWatching(id) {
    Net.watch(id);
    state = S.WATCH;
}

/* ---- drawing ---- */
// Text that shrinks until it fits in 440px
function drawText(str, x, y, size, color, align = "center") {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px sans-serif";
    while (ctx.measureText(str).width > 440 && size > 10)
        ctx.font = "bold " + --size + "px sans-serif";
    ctx.fillText(str, x, y);
}

// Long text on several centered lines (used for the boss's taunt). Breaks at spaces when it can, and never
// puts a closing mark such as 」 ！ ？ ｗ at the start of a line. Shrinks the font until it fits in maxLines.
function drawWrapped(str, x, y, size, color, maxW, lineH, maxLines) {
    const NO_START = "、。，．！？…」』）ｗ笑ー〜～";
    let lines = [];
    for (; size >= 12; size--) {
        ctx.font = "bold " + size + "px sans-serif";
        lines = [];
        let line = "";
        for (const seg of str.match(/[^ 　]+[ 　]*/g) || [str]) {
            const trimmed = (s) => s.replace(/[ 　]+$/, "");
            if (ctx.measureText(trimmed(line + seg)).width <= maxW) {
                line += seg;
                continue;
            }
            if (line) lines.push(trimmed(line));
            line = "";
            // a single piece that is too wide: break it by characters
            for (const ch of seg) {
                if (
                    line &&
                    ctx.measureText(trimmed(line + ch)).width > maxW &&
                    !NO_START.includes(ch)
                ) {
                    lines.push(trimmed(line));
                    line = "";
                }
                line += ch;
            }
        }
        if (line) lines.push(line.replace(/[ 　]+$/, ""));
        if (lines.length <= maxLines) break;
    }
    ctx.textAlign = "center";
    ctx.fillStyle = color;
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * lineH));
    return lines.length;
}

function drawCircle(x, y, r, color, filled = true) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    if (filled) {
        ctx.fillStyle = color;
        ctx.fill();
    } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
    }
}

const fillScreen = (color) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
};

function drawBarrier() {
    if (!barrier || state === S.OVER) return;
    Art.barrier(ctx, boss.x, boss.y, ABSORB_BARRIER_R, frame);
}
function drawMinions() {
    for (const z of minions) Art.minion(ctx, z, frame, ABSORB_MINION_HP);
}
function drawAbsorbRing() {
    const full = stock >= ABSORB_MAX_STOCK;
    ctx.save();
    ctx.lineWidth = 2;
    if (absorbing) {
        // 吸収中: 明るい輪が回る
        ctx.strokeStyle = full ? "#ffd36b" : BULLET_COLOR_SOFT;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.arc(player.x, player.y, ABSORB_RADIUS, frame / 20, frame / 20 + 7);
        ctx.stroke();
    } else {
        // 吸収していない: 範囲だけうっすら（使えないときは赤）
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = absLocked ? "#f66" : "#fff";
        ctx.setLineDash([2, 8]);
        ctx.beginPath();
        ctx.arc(player.x, player.y, ABSORB_RADIUS, 0, PI * 2);
        ctx.stroke();
    }
    ctx.restore();
}
function drawRoundBtn(b, on, color, label, sub) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, PI * 2);
    ctx.fillStyle = on ? color + "59" : color + "24";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    drawText(label, b.x, b.y + 2, 15, color);
    drawText(sub, b.x, b.y + 18, 10, color);
}
// 左下のゲージは下から: ♥（H-10）→ かすり（H-38）→ ストック（H-64）→ 吸収（H-90）。かすりゲージ（drawBetaHud）と重ならないよう間をあけてある
function drawAbsorbHud() {
    if (state !== S.PLAY) return;
    const full = stock >= ABSORB_MAX_STOCK;
    const GW = 160;
    if (ultFlash > 0) {
        ctx.globalAlpha = (ultFlash / 14) * 0.55;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
    }
    // ストック（満タンで奥義 READY: 金色に点滅）
    const pulse = full && frame % 24 < 12;
    ctx.fillStyle = "#26314a";
    ctx.fillRect(10, H - 64, GW, 8);
    ctx.fillStyle = full ? (pulse ? "#fff3c4" : "#ffd36b") : BULLET_COLOR_SOFT;
    ctx.fillRect(10, H - 64, (GW * stock) / ABSORB_MAX_STOCK, 8);
    drawText(
        full ? "奥義 READY！ Enterで一気に放出（満タン中は吸えない）" : "ストック " + stock + "/" + ABSORB_MAX_STOCK,
        10,
        H - 68,
        11,
        full ? "#ffd36b" : "#cfe",
        "left",
    );
    // 吸収ゲージ（Space）
    ctx.fillStyle = "#26314a";
    ctx.fillRect(10, H - 90, GW, 8);
    ctx.fillStyle = absLocked ? "#f66" : BULLET_COLOR_SOFT;
    ctx.fillRect(10, H - 90, (GW * absEnergy) / ABSORB_ENERGY_MAX, 8);
    if (absLocked) {
        ctx.fillStyle = "#fff"; // ここまで戻ると、また使える
        ctx.fillRect(10 + GW * ABSORB_ENERGY_UNLOCK - 1, H - 92, 2, 12);
    }
    drawText(absLocked ? "吸収（充電中…）" : absorbing ? "吸収中" : "吸収 [Space]", 10, H - 94, 11, absLocked ? "#f99" : "#cfe", "left");
    if (absMsg) {
        ctx.globalAlpha = Math.min(1, absMsg.t / 30);
        drawText(absMsg.text, CX, H - 130, 15, "#fff");
        ctx.globalAlpha = 1;
    }
    if (!aiPlay && !panelMode) {
        drawRoundBtn(absorbBtn(), absorbing, "#8ff5e0", "吸収", "Space");
        drawRoundBtn(releaseBtn(), fireBtnId >= 0 || keys.enter || pulse, "#ffd36b", full ? "奥義" : "放出", "Enter");
    }
}
// 自機スキン（買い切り・見た目だけ）。持っているかどうかはサーバーが決める。色の一覧とショップの見本は shop.js（skin() / skinColor()）
function skinColor(color) {
    if (color !== "#4df" || !window.PaymentsShop) return color; // 強化中の色（#fd3 / #f55 / #3c3）は、意味があるのでそのまま
    const id = window.PaymentsShop.skin();
    return (id && window.PaymentsShop.skinColor(id)) || color;
}
function drawPlayer(baseColor) {
    Art.player(ctx, { x: player.x, y: player.y, color: skinColor(baseColor), frame, hitR: PLAYER_HIT_R });
}

function drawBackdrop() {
    Art.backdrop(ctx, W, H, frame, fightForm());
}
// menu screens (mode select, practice ...): the same night sky, calm
const drawMenuBackdrop = () => Art.backdrop(ctx, W, H, frame, 0);

function drawBoss() {
    Art.boss(ctx, {
        x: boss.x,
        y: boss.y,
        form: fightForm(),
        frame,
        flash: bossFlash,
        hpRatio: boss.max > 0 ? Math.max(0, boss.hp) / boss.max : 1,
        lookX: (player.x - boss.x) / 160,
        lookY: (player.y - boss.y) / 300,
    });
}

function drawOrb(x, y, radius, color, highlight = false, id = null) {
    const r = radius + (highlight ? 2 : 0);
    const ball = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, 1, x, y, r);
    ball.addColorStop(0, "#ffffff");
    ball.addColorStop(0.2, color);
    ball.addColorStop(0.72, color);
    ball.addColorStop(1, "#15182b");
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = highlight ? 22 : 12;
    drawCircle(x, y, r, ball);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawCircle(x, y, r + 4, color, false);
    ctx.restore();
    if (id) drawOrbIcon(id, x, y, r);
}
// 玉の中の絵: 効果がひと目で分かるマーク（玉の色は位置の色、絵は「その玉の効果」）
//   橙 invert = 四方から内向きの矢印（操作が逆） / 赤 heal = ハート / 青 gag = ？ / 緑 swap = 水色と赤の丸の入れ替え
//   黄 back = 巻き戻し ⏪ / 紫 fake = ×（終わり）
function drawOrbIcon(id, x, y, r) {
    const s = r / 20;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(0,0,0,.55)";
    ctx.shadowBlur = 3;
    if (id === "invert") {
        for (let k = 0; k < 4; k++) {
            ctx.save();
            ctx.rotate((k * PI) / 2);
            ctx.beginPath();
            ctx.moveTo(15, 0);
            ctx.lineTo(5, 0);
            ctx.moveTo(10, -4.5);
            ctx.lineTo(5, 0);
            ctx.lineTo(10, 4.5);
            ctx.stroke();
            ctx.restore();
        }
    } else if (id === "heal") {
        ctx.beginPath();
        ctx.moveTo(0, 11);
        ctx.bezierCurveTo(-18, -1, -10, -14, 0, -5);
        ctx.bezierCurveTo(10, -14, 18, -1, 0, 11);
        ctx.fill();
    } else if (id === "gag") {
        ctx.font = "bold 28px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("?", 0, 2);
    } else if (id === "swap") {
        // 上: 水色の丸と赤の丸 / 下: 入れ替えの矢印（⇄）
        ctx.lineWidth = 2;
        for (const [cx, col] of [[-9, BULLET_COLOR_SOFT], [9, BULLET_COLOR_HARD]]) {
            ctx.beginPath();
            ctx.arc(cx, -8, 5.5, 0, PI * 2);
            ctx.fillStyle = col;
            ctx.fill();
            ctx.stroke();
        }
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-12, 6);
        ctx.lineTo(12, 6);
        ctx.moveTo(7, 1.5);
        ctx.lineTo(12, 6);
        ctx.lineTo(7, 10.5);
        ctx.moveTo(12, 14);
        ctx.lineTo(-12, 14);
        ctx.moveTo(-7, 9.5);
        ctx.lineTo(-12, 14);
        ctx.lineTo(-7, 18.5);
        ctx.stroke();
    } else if (id === "back") {
        for (const dx of [-6, 8]) {
            ctx.beginPath();
            ctx.moveTo(dx + 6, -9);
            ctx.lineTo(dx + 6, 9);
            ctx.lineTo(dx - 7, 0);
            ctx.closePath();
            ctx.fill();
        }
    } else if (id === "fake") {
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(-9, -9);
        ctx.lineTo(9, 9);
        ctx.moveTo(9, -9);
        ctx.lineTo(-9, 9);
        ctx.stroke();
    }
    ctx.restore();
}

function drawSelect() {
    const glow = ctx.createLinearGradient(0, 0, 0, H);
    glow.addColorStop(0, "#101a36");
    glow.addColorStop(0.55, "#111326");
    glow.addColorStop(1, "#090b15");
    fillScreen(glow);
    drawText("報酬を選ぶ", CX, 220, 28, "#fff");
    drawText("玉をクリック / タップ、または移動して触れる", CX, 254, 15, "#9bb4d8");
    if (!selectRandom) {
        // legend of the selection after form 1 (effects can change later, so it stays vague)
        drawText(
            "色玉の効果（途中で変わることがあります）",
            CX,
            50,
            15,
            "#aab",
        );
        SELECT_ORBS.forEach((id, i) => {
            const o = ORBS[id];
            const y = 86 + i * 26;
            drawCircle(CX - 130, y - 5, 7, o.color);
            drawText(o.name + "玉　" + o.hint, CX - 112, y, 16, "#ddd", "left");
        });
    } else
        drawText(
            "どの色がどの効果かは、毎回変わります(規則があります)",
            CX,
            50,
            15,
            "#aab",
        );
    SELECT_ORBS.forEach((id, i) => {
        const q = selectOrbPos(i);
        const hovered = i === selectHover;
        const color = ORBS[id].color;
        drawOrb(q.x, q.y, SEL_R, color, hovered, selectEffect(i)); // 絵は「この玉の効果」
        drawText(ORBS[id].name + "玉", q.x, q.y + 48, 15, hovered ? "#fff" : "#c5cee0");
    });
    drawPlayer("#4df");
}

function drawField() {
    drawBackdrop();
    // boss
    drawBoss();
    drawBarrier();

    // beams (warning line, then the real beam)
    for (const b of beams) {
        const active = b.age > b.warn;
        if (!(active || b.age <= b.warnVis)) continue;
        const path = beamPath(b);
        const trace = () => {
            ctx.beginPath();
            path.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
        };
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (active) {
            // 本物のビーム: 外側の光 → 色の帯 → 白い芯（当たり判定の太さ b.w は変えない）
            ctx.globalCompositeOperation = "lighter";
            trace();
            ctx.strokeStyle = "rgba(255,60,110,.22)";
            ctx.lineWidth = b.w * 2.6;
            ctx.stroke();
            trace();
            ctx.strokeStyle = "rgba(255,110,150,.7)";
            ctx.lineWidth = b.w * 1.4;
            ctx.stroke();
            ctx.globalCompositeOperation = "source-over";
            trace();
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = Math.max(2, b.w * 0.72);
            ctx.stroke();
        } else {
            // 予告線: 点線が流れる。消える直前だけ点滅（消えずにそのまま撃つ従来のビームは点滅させない）
            let a = 0.55;
            if (b.warnVis < b.warn && b.warnVis - b.age <= 15 && Math.floor(b.age / 4) % 2 === 0) a = 0.95;
            trace();
            ctx.strokeStyle = "rgba(255,80,110," + a * 0.25 + ")";
            ctx.lineWidth = 7;
            ctx.stroke();
            trace();
            ctx.strokeStyle = a > 0.9 ? "rgba(255,200,205,.95)" : "rgba(255,95,120,.8)";
            ctx.lineWidth = 2;
            ctx.setLineDash([10, 8]);
            ctx.lineDashOffset = -b.age * 1.5;
            ctx.stroke();
        }
        ctx.restore();
    }
    // blast markers (いろんな攻撃): a warning circle that shrinks, then the red blast area
    for (const h of hazards) {
        ctx.save();
        if (h.done) {
            const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r);
            g.addColorStop(0, "rgba(255,230,200,.55)");
            g.addColorStop(0.6, "rgba(255,75,105,.38)");
            g.addColorStop(1, "rgba(255,75,105,.15)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(h.x, h.y, h.r, 0, PI * 2);
            ctx.fill();
            ctx.strokeStyle = "rgba(255,120,140,.95)";
            ctx.lineWidth = 2.5;
            ctx.stroke();
        } else {
            ctx.strokeStyle = "rgba(255,190,80,.65)";
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.lineDashOffset = -frame;
            ctx.beginPath();
            ctx.arc(h.x, h.y, h.r, 0, PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeStyle = "rgba(255,225,130,.9)";
            ctx.beginPath();
            ctx.arc(h.x, h.y, h.r * (1 - h.age / h.delay), 0, PI * 2);
            ctx.stroke();
            ctx.strokeStyle = "rgba(255,190,80,.45)"; // crosshair
            ctx.beginPath();
            ctx.moveTo(h.x - 7, h.y);
            ctx.lineTo(h.x + 7, h.y);
            ctx.moveTo(h.x, h.y - 7);
            ctx.lineTo(h.x, h.y + 7);
            ctx.stroke();
        }
        ctx.restore();
    }
    // streaks behind the orange wall while it drops (one path per streak style, so it stays light)
    for (const [len, w, a] of [
        [70, 2, 0.16],
        [34, 4, 0.3],
    ]) {
        ctx.beginPath();
        let any = false;
        for (const b of bullets)
            if (b.row && b.row.mode === "dash") {
                ctx.moveTo(b.x, b.y);
                ctx.lineTo(b.x, b.y - len);
                any = true;
            }
        if (!any) break;
        ctx.strokeStyle = "rgba(255,136,0," + a + ")";
        ctx.lineWidth = w;
        ctx.stroke();
    }
    // bullets (faint while waiting)
    for (const b of bullets) {
        ctx.globalAlpha = b.delay > 0 ? 0.3 : 1;
        // 吸える弾 = 水色の輪、吸えない弾 = 白い芯（art.js）
        Art.bullet(ctx, b.x, b.y, b.r, bulletColor(b), isSoft(b));
        ctx.globalAlpha = 1;
    }
    // falling orbs
    for (const o of orbs) {
        const c = ORBS[o.id].color;
        drawOrb(o.x, o.y, 12, c, true, o.id);
    }
    // 雑魚・撃ち返した弾・吸収の輪・自機（無敵中は点滅）
    drawMinions();
    shots.forEach((s) => Art.shot(ctx, s.x, s.y, s.vx || 0, s.vy || -9, !!s.mul)); // 奥義の弾は大きく白っぽい
    drawAbsorbRing();
    if (player.inv % 6 < 3)
        drawPlayer(grazePower > 0 ? "#fd3" : dmgMul >= 3 ? "#f55" : dmgMul > 1 ? "#3c3" : "#4df");
    drawFx();
    drawDark(); // a viewer turned the lights off

    // HUD
    Art.bossBar(ctx, { x: 10, y: 9, w: W - 20, h: 10, ratio: Math.max(0, boss.hp) / boss.max, form: fightForm(), barrier, frame }); // バリア中は灰色
    const formTitle = gameMode.formTitles && gameMode.formTitles[fightForm()]; // 理不尽 forms 5-7 have a subtitle
    drawText(
        gameMode.uniform
            ? formLabel(fightForm()) // いろんな攻撃: "#01 螺旋追跡網"
            : "第" +
                  FORM_NAMES[fightForm()] +
                  "形態" +
                  (formTitle ? "「" + formTitle + "」" : "") +
                  (detour ? "（戻された）" : ""),
        10,
        36,
        14,
        "#aab",
        "left",
    );
    if (gameMode.rl) drawText(RL.hud(), 10, 52, 11, "#6d6", "left"); // what the boss AI is doing
    drawAbsorbHud();
    // many hearts would not fit: show "♥×N" above 16
    drawText(
        player.hp > 16 ? "♥×" + player.hp : "♥".repeat(Math.max(0, player.hp)),
        10,
        H - 10,
        16,
        "#f66",
        "left",
    );
    if (practice) drawText("練習　Esc: ポーズ", CX, H - 10, 11, "#6d6");
    // top right: the colour that fell last (the base of the next orb selection, see enterSelect)
    if (lastOrbColor) {
        const lo = ORBS[lastOrbColor];
        drawText("最後 " + lo.name, W - 24, 36, 13, "#aab", "right");
        drawCircle(W - 14, 31, 6, lo.color);
    } else drawText("最後 なし", W - 10, 36, 13, "#667", "right");
    if (invincible) drawText("ADMIN: 無敵", W - 10, 52, 14, "#fc3", "right");
    if (attackMul !== 1 || playerMaxHp !== PLAYER_MAX_HP)
        drawText(
            "ADMIN: 攻撃力×" + attackMul + " 体力" + playerMaxHp,
            W - 10,
            invincible ? 68 : 52,
            12,
            "#fc3",
            "right",
        );
    if (invertTimer > 0)
        drawText(
            "操作反転 " + Math.ceil(invertTimer / 60) + "秒",
            W - 10,
            H - 10,
            16,
            "#f93",
            "right",
        );
    if (swapTimer > 0)
        drawText(
            "色反転 " + Math.ceil(swapTimer / 60) + "秒　水色=被弾 / 赤=吸収",
            W - 10,
            H - 98,
            14,
            "#6e6",
            "right",
        );
    drawBetaHud(); // graze gauge, boss speech
}

// top 10 at the top of the title screen: "rank. name", the score, the time each form was defeated and the HP left
const SCORE_X = 118; // right edge of the score column
const SCORE_COLS_X = [164, 209, 254, 299, 344, 389, 434]; // right edges of the form time columns (7 forms at most)
const RANKED_MODES = MODES.filter((m) => m.ranked); // only these have a ranking (RLモード has none)
const boardTab = (i) => ({ x: CX - 112 + i * 118, y: 184, w: 106, h: 20 }); // buttons that switch the ranking
// shorten a text with "…" until it fits in maxW pixels (uses the current font)
function fitText(str, maxW) {
    if (ctx.measureText(str).width <= maxW) return str;
    const chars = [...str];
    while (
        chars.length > 1 &&
        ctx.measureText(chars.join("") + "…").width > maxW
    )
        chars.pop();
    return chars.join("") + "…";
}
function drawScoreboard() {
    if (!SCORE_ENABLED) return;
    const board = boards[boardMode];
    const nForms = Scoring.MODES[boardMode].forms; // 7 for 理不尽, 4 for 通常
    const hpX = SCORE_COLS_X[nForms - 1] + 40; // the HP column follows the last form column
    ctx.textAlign = "left";
    ctx.fillStyle = "#fc3";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText("TOP " + SCORE_TOP_N, 10, 22);
    ctx.font = "9px sans-serif";
    // column headers
    ctx.fillStyle = "#889";
    ctx.textAlign = "right";
    ctx.fillText("SCORE", SCORE_X, 22);
    SCORE_COLS_X.slice(0, nForms).forEach((x, k) =>
        ctx.fillText("第" + FORM_NAMES[k], x, 22),
    );
    ctx.fillText("HP", hpX, 22);
    if (!board.rows.length) {
        ctx.textAlign = "left";
        const msg = {
            loading: "読み込み中…",
            error: "ランキングを取得できません",
            ok: "まだ記録がありません",
        }[board.status];
        ctx.fillText(msg, 10, 40);
        return;
    }
    board.rows.slice(0, SCORE_TOP_N).forEach((r, i) => {
        const y = 40 + i * 14;
        const main = i === 0 ? "#fd0" : "#ccd";
        ctx.font = "9px sans-serif";
        ctx.fillStyle = main;
        ctx.textAlign = "left";
        ctx.fillText(fitText(i + 1 + ". " + r.name, 66), 10, y); // "rank. name"
        ctx.textAlign = "right";
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(fmtScore(r.score), SCORE_X, y);
        ctx.font = "9px sans-serif";
        const sp = r.splits || [];
        SCORE_COLS_X.slice(0, nForms).forEach((x, k) => {
            const ms = sp[k];
            ctx.fillStyle = ms == null ? "#667" : main;
            ctx.fillText(ms == null ? SCORE_NA_TEXT : fmtTime(ms), x, y);
        });
        ctx.fillStyle = r.cleared ? main : "#667";
        ctx.fillText(r.cleared ? "♥" + r.hp : SCORE_NA_TEXT, hpX, y);
    });
}
// the two buttons under the ranking: 理不尽 / 通常
function drawBoardTabs() {
    if (!SCORE_ENABLED) return;
    RANKED_MODES.forEach((m, i) => {
        const b = boardTab(i);
        const sel = m.id === boardMode;
        Art.rr(ctx, b.x, b.y, b.w, b.h, 10);
        ctx.fillStyle = sel ? m.color : "rgba(30,32,56,.85)";
        ctx.fill();
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        drawText(
            m.label.replace("モード", "") + "ランキング",
            b.x + b.w / 2,
            b.y + 14,
            11,
            sel ? "#000" : "#ccd",
        );
    });
}
function drawRunResult(y1, y2) {
    if (!lastRun) return;
    drawText(
        (lastRun.cleared
            ? "クリアタイム " +
              fmtTime(lastRun.totalMs) +
              "　残り体力 " +
              lastRun.hp
            : (gameMode.uniform
                  ? formLabel(lastRun.form - 1)
                  : "第" + FORM_NAMES[lastRun.form - 1] + "形態") +
              "　生存 " +
              fmtTime(lastRun.totalMs)) +
            (lastRun.score != null
                ? "　スコア " + fmtScore(lastRun.score)
                : ""), // practice runs have no score
        CX,
        y1,
        15,
        "#aab",
    );
    if (lastRun.rank)
        drawText(lastRun.rank + "位に登録しました！", CX, y2, 18, "#fd0");
    else if (usedAdmin)
        drawText("ADMIN使用のため記録されません", CX, y2, 13, "#fc3");
}

// practice: "retry" and "back to the form list" buttons on the game over / clear screens
function drawPracticeButtons() {
    [
        [practRetryBtn(), "もう一度 (Enter)", "#6d6"],
        [practMenuBtn(), "形態選択へ (Esc)", "#6af"],
    ].forEach(([b, label, color]) => {
        ctx.fillStyle = color;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        drawText(label, b.x + b.w / 2, b.y + 29, 15, "#012");
    });
}

const MODE_LABEL = (id) =>
    (MODES.find((m) => m.id === id) || { label: id }).label;

function drawWatchList() {
    drawMenuBackdrop();
    drawText("観戦", CX, 70, 30, "#6af");
    drawText("いまプレイ中の人を選んでください", CX, 100, 14, "#aab");
    const rows = Net.list.slice(0, 8);
    rows.forEach((r, i) => {
        const b = watchRow(i);
        ctx.fillStyle = "#2a2a3c";
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = "#6af";
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        drawText("プレイヤー#" + r.id, b.x + 12, b.y + 27, 16, "#fff", "left");
        const f = FORM_NAMES[r.form] ? "第" + FORM_NAMES[r.form] + "形態" : "";
        drawText(
            MODE_LABEL(r.mode) + " " + f + " ♥" + r.hp,
            b.x + b.w - 12,
            b.y + 27,
            12,
            "#aab",
            "right",
        );
    });
    if (!rows.length)
        drawText(
            Net.listAt ? "いまプレイ中の人はいません" : "読み込み中…",
            CX,
            200,
            16,
            "#889",
        );
    const bk = watchBack();
    ctx.fillStyle = "#334";
    ctx.fillRect(bk.x, bk.y, bk.w, bk.h);
    drawText("戻る (Esc)", bk.x + bk.w / 2, bk.y + 21, 12, "#ccd");
}

function drawSettings() {
    drawMenuBackdrop();
    drawText("設定", CX, 90, 30, "#fff");
    const vol = Sound.getVolume();
    const muted = Sound.isMuted();
    const frameRow = (i) => {
        const r = setRow(i);
        ctx.fillStyle = "#2a2a3c";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = setIdx === i ? "#6af" : "#445";
        ctx.lineWidth = setIdx === i ? 3 : 2;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        return r;
    };
    [
        ["BGM の音量", vol.bgm],
        ["効果音の音量", vol.se],
    ].forEach(([label, val], i) => {
        const r = frameRow(i);
        const t = setTrack(i);
        drawText(label, r.x + 18, r.y + 30, 16, "#fff", "left");
        drawText(Math.round(val * 100) + "%", r.x + r.w - 18, r.y + 30, 16, muted ? "#889" : "#8cf", "right");
        ctx.fillStyle = "#445";
        ctx.fillRect(t.x, t.y, t.w, t.h);
        ctx.fillStyle = muted ? "#668" : "#6af";
        ctx.fillRect(t.x, t.y, t.w * val, t.h);
        drawCircle(t.x + t.w * val, t.y + t.h / 2, 10, "#fff");
    });
    const m = frameRow(2);
    drawText("ミュート", m.x + 18, m.y + 43, 16, "#fff", "left");
    drawText(muted ? "ON（音が出ません）" : "OFF", m.x + m.w - 18, m.y + 43, 16, muted ? "#f88" : "#8cf", "right");
    const bk = watchBack();
    ctx.fillStyle = "#334";
    ctx.fillRect(bk.x, bk.y, bk.w, bk.h);
    if (setIdx === 3) {
        ctx.strokeStyle = "#6af";
        ctx.lineWidth = 2;
        ctx.strokeRect(bk.x, bk.y, bk.w, bk.h);
    }
    drawText("戻る (Esc)", bk.x + bk.w / 2, bk.y + 21, 12, "#ccd");
    drawText("W/S・↑↓ で選択　A/D・←→ で調整　Enter で切り替え", CX, 470, 13, "#889");
    drawText("スライダーはドラッグでも動かせます / 「-」キーでもミュートできます", CX, 494, 12, "#667");
}

// the watched player's screen, redrawn from the latest snapshot sent by the server (already validated there)
function drawWatch() {
    drawMenuBackdrop();
    const s = Net.snap;
    const bk = watchBack();
    if (!s) {
        drawText(
            Net.endedAt ? "プレイが終了しました" : "接続中…",
            CX,
            H / 2,
            20,
            "#889",
        );
    } else {
        // the watched screen may have another width: fit it in, centered
        const k = Math.min(1, W / s.w);
        ctx.save();
        ctx.translate(CX - (s.w * k) / 2, (H - H * k) / 2);
        ctx.scale(k, k);
        ctx.font = "48px serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        if (!s.l) ctx.fillText(s.k ? "💀" : "👿", s.b[0], s.b[1] + 16);
        for (const [bw, active, pts] of s.e) {
            ctx.beginPath();
            for (let i = 0; i < pts.length; i += 2)
                i ? ctx.lineTo(pts[i], pts[i + 1]) : ctx.moveTo(pts[0], pts[1]);
            ctx.strokeStyle = active ? "#fff" : "rgba(255,80,80,.5)";
            ctx.lineWidth = active ? bw : 2;
            ctx.stroke();
        }
        for (const [color, r, faint, pts] of s.g) {
            ctx.globalAlpha = faint ? 0.3 : 1;
            for (let i = 0; i < pts.length; i += 2)
                drawCircle(pts[i], pts[i + 1], r, color);
            ctx.globalAlpha = 1;
        }
        for (const [x, y, id] of s.o) {
            const c = ORBS[id] ? ORBS[id].color : "#fff";
            drawCircle(x, y, s.l ? SEL_R : 12, c);
            drawCircle(x, y, s.l ? SEL_R + 5 : 17, c + "8", false);
        }
        if (s.l) drawText("好きな玉を選んでいます…", s.w / 2, 240, 22, "#fff");
        ctx.fillStyle = "#9ef";
        for (let i = 0; i < s.sh.length; i += 2)
            ctx.fillRect(s.sh[i] - 1, s.sh[i + 1] - 6, 3, 10);
        if (s.p[2]) {
            const col = s.p[4] === 2 ? "#f55" : s.p[4] === 1 ? "#3c3" : "#4df";
            drawCircle(s.p[0], s.p[1], 9, col, false);
            drawCircle(s.p[0], s.p[1], PLAYER_HIT_R, "#fff");
        }
        if (s.dk) {
            ctx.fillStyle = "rgba(0,0,0,.6)"; // the player is in the dark right now
            ctx.fillRect(0, 0, s.w, H);
        }
        if (s.q) drawBubble(s.q, Math.max(60, Math.min(s.w - 60, s.b[0])), s.b[1] + 56);
        ctx.restore();
        // HUD (boss HP, form, hearts)
        ctx.fillStyle = "#333";
        ctx.fillRect(10, 24, W - 20, 8);
        ctx.fillStyle = "#e44";
        ctx.fillRect(10, 24, ((W - 20) * s.b[2]) / s.b[3], 8);
        const m = MODES.find((x) => x.id === s.m);
        const title = m && m.formTitles && m.formTitles[s.f];
        drawText(
            "第" +
                (FORM_NAMES[s.f] || "?") +
                "形態" +
                (title ? "「" + title + "」" : "") +
                (s.d ? "（戻された）" : ""),
            10,
            52,
            14,
            "#aab",
            "left",
        );
        drawText(
            s.p[3] > 16 ? "♥×" + s.p[3] : "♥".repeat(s.p[3]),
            10,
            H - 54,
            16,
            "#f66",
            "left",
        );
        if (Net.endedAt)
            drawText("プレイが終了しました", CX, H / 2, 22, "#fc3");
    }
    drawText(
        "観戦中" + (Net.watching !== null ? " プレイヤー#" + Net.watching : ""),
        CX,
        H - 10,
        12,
        "#6af",
    );
    drawMeddleButtons();
    ctx.fillStyle = "#334";
    ctx.fillRect(bk.x, bk.y, bk.w, bk.h);
    drawText("戻る (Esc)", bk.x + bk.w / 2, bk.y + 21, 12, "#ccd");
}

function drawOverlay() {
    switch (state) {
        case S.WLIST:
            drawWatchList();
            break;
        case S.WATCH:
            drawWatch();
            break;
        case S.SETTINGS:
            drawSettings();
            break;
        case S.TITLE:
            Art.title(ctx, { W, CX, frame }); // 背景・ボス・ロゴ・スタート表示（art.js）
            {
                const nar = W < 560; // phone in portrait: tighter lines so they stay clear of the shop button
                drawText("移動: WASD・矢印キー / スマホは画面をドラッグ", CX, nar ? 524 : 546, nar ? 13 : 14, "#8f9ad0");
                drawText("攻撃: Space長押しで水色の弾を吸収 → Enter長押しで撃ち返す", CX, nar ? 540 : 566, 13, "#8f9ad0");
                drawText("満タンまで溜めて放出すると奥義（大ダメージ・雑魚も全滅）", CX, nar ? 556 : 584, 13, "#e0b85a");
            }
            drawScoreboard();
            drawBoardTabs();
            {
                const sb = settingsBtn();
                Art.button(ctx, sb.x, sb.y, sb.w, sb.h, "⚙ 設定 (O)", "#66aaff", { frame });
                const ab = aiBtn();
                Art.button(ctx, ab.x, ab.y, ab.w, ab.h, "🤖 AIプレイ (P)", "#66aaff", { frame });
                if (window.PaymentsShop) {
                    const hb = shopBtn();
                    Art.button(ctx, hb.x, hb.y, hb.w, hb.h, "🛒 ショップ", "#66aaff", { frame });
                }
            }
            if (Net.available() && Net.online !== null) {
                const wb = watchBtn();
                Art.button(ctx, wb.x, wb.y, wb.w, wb.h, "👀 観戦する (V)", "#66aaff", { frame });
            }
            break;
        case S.MODE:
            drawMenuBackdrop();
            drawText(aiPlay ? "AIが遊ぶモードを選んでください" : "モードを選んでください", CX, 160, aiPlay ? 24 : 28, aiPlay ? "#8cf" : "#fff");
            MODE_MENU.forEach((m, i) => {
                const b = modeBtn(i);
                const sel = i === modeIdx;
                Art.rr(ctx, b.x, b.y, b.w, b.h, 12);
                const mg = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
                mg.addColorStop(0, sel ? m.color : "#262a44");
                mg.addColorStop(1, sel ? Art.dark(m.color, 0.35) : "#161828");
                ctx.fillStyle = mg;
                ctx.fill();
                ctx.save();
                ctx.shadowColor = m.color;
                ctx.shadowBlur = sel ? 16 : 0;
                ctx.strokeStyle = m.color;
                ctx.lineWidth = sel ? 3 : 2;
                ctx.stroke();
                ctx.restore();
                drawText(m.label, CX, b.y + 29, 24, sel ? "#000" : "#fff");
                drawText(m.desc, CX, b.y + 51, 13, sel ? "#112" : "#aab");
            });
            drawText(
                "W/S・矢印で選択、Enter か タップで決定",
                CX,
                560,
                14,
                "#889",
            );
            if (aiPlay && MODE_MENU[modeIdx].rl)
                drawText(
                    AI_BOSS_LEARNS ? "※ボスはAIの動きから学習します（みんなのボスにも反映）" : "※ボスは学習しません",
                    CX,
                    590,
                    12,
                    AI_BOSS_LEARNS ? "#fc3" : "#8cf",
                );
            else if (modeIdx === COOP_IDX)
                drawText(
                    aiPlay ? "※AIは協力プレイを遊べません" : "※協力プレイはランキングに登録されません",
                    CX,
                    590,
                    12,
                    "#fc3",
                );
            else if (modeIdx === PRACTICE_IDX)
                drawText(
                    "※練習モードはランキングに登録されません",
                    CX,
                    590,
                    12,
                    "#fc3",
                );
            const mb = modeBack();
            ctx.fillStyle = "#334";
            ctx.fillRect(mb.x, mb.y, mb.w, mb.h);
            drawText("タイトルへ (Esc)", mb.x + mb.w / 2, mb.y + 20, 12, "#ccd");
            break;
        case S.PRACT: {
            drawMenuBackdrop();
            drawText("練習モード", CX, 130, 30, "#6d6");
            drawText(
                "モードを選んで、練習する形態を選んでください",
                CX,
                165,
                14,
                "#aab",
            );
            PRACT_MODES.forEach((m, i) => {
                const b = practTab(i);
                const sel = i === practMode;
                ctx.fillStyle = sel ? m.color : "#2a2a3c";
                ctx.fillRect(b.x, b.y, b.w, b.h);
                ctx.strokeStyle = m.color;
                ctx.lineWidth = 2;
                ctx.strokeRect(b.x, b.y, b.w, b.h);
                drawText(
                    m.label,
                    b.x + b.w / 2,
                    b.y + 25,
                    11,
                    sel ? "#000" : "#fff",
                );
            });
            const pm = PRACT_MODES[practMode];
            pm.bossHp.forEach((hp, i) => {
                if (!practRowShown(i)) return;
                const b = practRow(i);
                const sel = i === practForm;
                ctx.fillStyle = sel ? pm.color : "#2a2a3c";
                ctx.fillRect(b.x, b.y, b.w, b.h);
                ctx.strokeStyle = pm.color;
                ctx.lineWidth = 2;
                ctx.strokeRect(b.x, b.y, b.w, b.h);
                const title = pm.formTitles && pm.formTitles[i];
                drawText(
                    pm.uniform
                        ? formLabel(i, pm) // いろんな攻撃: "#01 螺旋追跡網"
                        : "第" +
                              FORM_NAMES[i] +
                              "形態" +
                              (title ? "「" + title + "」" : ""),
                    CX,
                    b.y + 26,
                    16,
                    sel ? "#000" : "#fff",
                );
            });
            if (practCanScroll()) {
                // the list is longer than the screen: arrows on the right (▲ / ▼ gray when there is nothing more)
                for (const dir of [-1, 1]) {
                    const a = practArrow(dir);
                    const more =
                        dir < 0
                            ? practScroll > 0
                            : practScroll + PRACT_ROWS < pm.bossHp.length;
                    ctx.fillStyle = more ? pm.color : "#2a2a3c";
                    ctx.fillRect(a.x, a.y, a.w, a.h);
                    drawText(dir < 0 ? "▲" : "▼", a.x + a.w / 2, a.y + 26, 16, more ? "#000" : "#667");
                }
                drawText(
                    practForm + 1 + " / " + pm.bossHp.length,
                    CX + 173,
                    246 + (PRACT_ROWS * 44) / 2,
                    11,
                    "#889",
                );
            }
            drawText(
                "A/D・←→ でモード切替　W/S・↑↓ で選択　Enter / タップで開始",
                CX,
                572,
                12,
                "#889",
            );
            if (pm.uniform)
                drawText(
                    "体力・攻撃力は全部同じ（玉なし）",
                    CX,
                    588,
                    11,
                    "#fc4",
                );
            const bk = practBack();
            ctx.fillStyle = "#334";
            ctx.fillRect(bk.x, bk.y, bk.w, bk.h);
            drawText("戻る (Esc)", bk.x + bk.w / 2, bk.y + 21, 12, "#ccd");
            break;
        }
        case S.GAG: {
            const b = BTN_GAG_DONE;
            fillScreen("rgba(0,0,40,.9)");
            if (gagStep === 0) {
                drawText("一発芸タイム！", CX, 200, 30, "#6af");
                drawText(gagText, CX, 320, 28, "#fff");
            } else {
                drawText(
                    "最終確認 " + gagStep + "/" + GAG_CONFIRMS.length,
                    CX,
                    200,
                    30,
                    "#fc3",
                );
                drawText(GAG_CONFIRMS[gagStep - 1], CX, 320, 26, "#fff");
            }
            ctx.fillStyle = gagLock > 0 ? "#456" : "#6af"; // both buttons look the same: you have to read them
            if (gagStep === 0) {
                ctx.fillRect(b.x, b.y, b.w, b.h);
                drawText("やりました！", CX, 460, 22, "#012");
                drawText("終わったらボタンを押してね", CX, 520, 14, "#889");
            } else {
                [0, 1].forEach((side) => {
                    const q = gagBtn(side);
                    ctx.fillStyle = gagLock > 0 ? "#456" : "#6af"; // drawText changes the fill color, so set it for each button
                    ctx.fillRect(q.x, q.y, q.w, q.h);
                    drawText(
                        side === (gagSwap ? 1 : 0) ? "はい" : "いいえ",
                        q.x + q.w / 2,
                        q.y + 40,
                        22,
                        "#012",
                    );
                });
                drawText(
                    "ボタンを押してね（←→キーでも選べます）",
                    CX,
                    520,
                    14,
                    "#889",
                );
            }
            break;
        }
        case S.FAKE: {
            const b = BTN_FAKE_RESTART;
            fillScreen("#000");
            Art.glowText(ctx, "GAME OVER", CX, 260, 52, { fill: "#ff3b4a", stroke: "#2a0006", strokeW: 8, glow: "#ff1f3a", blur: 24, spacing: 2 });
            ctx.fillStyle = "#ddd";
            ctx.fillRect(b.x, b.y, b.w, b.h);
            drawText("RESTART", CX, 380, 22, "#000");
            drawText(
                "待つか、RESTARTを押すと再開",
                W - 4,
                H - 4,
                11,
                "#889",
                "right",
            ); // no number: the wait grows
            break;
        }
        case S.FCLEAR:
            drawText("CLEAR", CX, 320, 64, "#fd0");
            break;
        case S.OVER:
            fillScreen("rgba(0,0,0,.8)");
            Art.glowText(ctx, "GAME OVER", CX, 205, 48, { fill: "#ff3b4a", stroke: "#2a0006", strokeW: 8, glow: "#ff1f3a", blur: 24, spacing: 2 });
            // the boss's taunt can be long: wrap it (max 3 lines) above the result
            drawWrapped("👿「" + tauntText + "」", CX, 268, 20, "#fff", Math.min(W - 40, 420), 27, 3);
            drawRunResult(365, 392);
            if (practice) drawPracticeButtons();
            else
                drawText(
                    "タップ / クリック / Enter でもう一度",
                    CX,
                    420,
                    16,
                    "#889",
                );
            break;
        case S.WIN:
            fillScreen("rgba(0,0,0,.8)");
            drawText(
                practice ? "練習クリア！" : "本物のCLEAR！",
                CX,
                280,
                44,
                "#fd0",
            );
            drawText("ちゃんと避けられたね", CX, 340, 20, "#fff");
            drawRunResult(372, 398);
            if (practice) drawPracticeButtons();
            else
                drawText(
                    "タップ / クリック / Enter でもう一度",
                    CX,
                    420,
                    16,
                    "#889",
                );
            break;
    }
}

function draw() {
    ctx.clearRect(0, 0, W, H);
    if (state === S.SELECT) drawSelect();
    else if (shake > 0) {
        ctx.save(); // screen shake: shift only the playfield, not the HUD overlay
        const a = Math.min(4, shake * 0.6);
        ctx.translate(
            (Math.random() - 0.5) * 2 * a,
            (Math.random() - 0.5) * 2 * a,
        );
        drawField();
        ctx.restore();
    } else drawField();
    drawOverlay();
    if (Net.online !== null)
        drawText("👥 " + Net.online, W - 8, 12, 11, "#8cf", "right");
    if (keyDebug.t > 0)
        drawText(keyDebug.text, W - 6, H - 26, 11, "#8c8", "right");
    if (aiPlay) aiDraw(); // "AI playing" info (ai.js)
    if (paused) drawPause();
}

function drawPause() {
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(0, 0, W, H);
    drawText("ポーズ中", CX, 230, 36, "#fff");
    const r = pauseResumeBtn();
    ctx.fillStyle = "#6af";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    drawText("再開", r.x + r.w / 2, r.y + 33, 20, "#012");
    const q = pauseQuitBtn();
    ctx.fillStyle = "#334";
    ctx.fillRect(q.x, q.y, q.w, q.h);
    ctx.strokeStyle = "#889";
    ctx.lineWidth = 2;
    ctx.strokeRect(q.x, q.y, q.w, q.h);
    drawText(practice ? "形態選択へ" : "やめてタイトルへ", q.x + q.w / 2, q.y + 32, 18, "#ccd");
    drawText("Esc / Enter: 再開　Q: " + (practice ? "形態選択へ" : "やめる"), CX, 430, 12, "#aab");
    if (!practice) drawText("やめると、この挑戦は最初からになります", CX, 452, 12, "#f99");
}

/* ---- screen size ---- */
// Fill the window: the logical width follows the window aspect ratio (the height stays 640).
// Narrower than 3:4 -> keep 480 wide and letterbox vertically; wider than MAX_W -> letterbox sideways.
function layout() {
    const vw = window.innerWidth,
        vh = window.innerHeight;
    const oldCX = CX;
    W = Math.min(MAX_W, Math.max(MIN_W, Math.round((H * vw) / vh)));
    CX = W / 2;
    const scale = Math.min(vw / W, vh / H);
    const cssW = W * scale,
        cssH = H * scale;
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";

    // sharp rendering: backing store = displayed size in device pixels
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);

    layoutTouchUI(vh - cssH);

    // keep everything that depends on the width in sync
    PLAYER_START.x = CX;
    BTN_FAKE_RESTART.x = CX - BTN_FAKE_RESTART.w / 2;
    BTN_GAG_DONE.x = CX - BTN_GAG_DONE.w / 2;
    MODE_BTN.x = CX - MODE_BTN.w / 2;
    if (typeof player !== "undefined" && CX !== oldCX) {
        player.x += CX - oldCX; // stay at the same place relative to the center
        clampPlayer();
        boss.x += CX - oldCX;
    }
}
window.addEventListener("resize", layout);
// Leaving fullscreen: the browser reports the new window size a moment later, so lay out again a few times
// (otherwise the canvas can keep the fullscreen size and part of the screen is cut off).
const relayout = () => {
    layout();
    requestAnimationFrame(layout);
    setTimeout(layout, 150);
    setTimeout(layout, 500);
};
document.addEventListener("fullscreenchange", relayout);
document.addEventListener("webkitfullscreenchange", relayout);
if (window.visualViewport)
    window.visualViewport.addEventListener("resize", layout); // mobile: address bar shows / hides

// switching to another tab pauses the fight (the browser stops the game loop there anyway)
document.addEventListener("visibilitychange", () => {
    if (document.hidden) setPaused(true);
});

/* ---- smartphone: thumb panel under the field, pause button, landscape hint ---- */
const touchUI = document.getElementById("touch-ui");
const tbAbsorb = document.getElementById("tb-absorb");
const tbFire = document.getElementById("tb-fire");
const tbPause = document.getElementById("tb-pause");
const PANEL_H = 104;
let panelMode = false; // true = the 吸収 / 放出 buttons are the DOM buttons under the field (not drawn on the canvas)
const safeProbe = document.createElement("div");
safeProbe.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom,0px)";
document.body.appendChild(safeProbe);
function layoutTouchUI(spare) {
    if (!touchUI || !IS_TOUCH) return;
    const safeB = safeProbe.offsetHeight || 0;
    const total = PANEL_H + safeB;
    panelMode = spare >= total; // room under the field for the thumb buttons
    touchUI.hidden = false;
    touchUI.classList.toggle("float", !panelMode);
    canvas.style.marginBottom = panelMode ? total + "px" : ""; // field + panel are centred together
}
function holdButton(el, getId, setId) {
    el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (aiPlay || paused || state !== S.PLAY) return;
        el.setPointerCapture(e.pointerId);
        setId(e.pointerId);
    });
    const up = (e) => {
        if (getId() === e.pointerId) setId(-1);
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
}
if (touchUI && IS_TOUCH) {
    holdButton(tbAbsorb, () => absorbBtnId, (v) => (absorbBtnId = v));
    holdButton(tbFire, () => fireBtnId, (v) => (fireBtnId = v));
    tbPause.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        setPaused(true);
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault()); // no long-press menu
}
let tbShown = "";
function syncTouchUI() {
    if (!touchUI || !IS_TOUCH) return;
    const play = state === S.PLAY && !paused && !aiPlay;
    const key = [canPause() && !paused, play, panelMode, absorbBtnId >= 0, fireBtnId >= 0, stock >= ABSORB_MAX_STOCK].join();
    if (key === tbShown) return; // touch the DOM only when something changed
    tbShown = key;
    tbPause.style.visibility = canPause() && !paused ? "visible" : "hidden";
    tbAbsorb.style.visibility = tbFire.style.visibility = play ? "visible" : "hidden";
    tbAbsorb.classList.toggle("on", absorbBtnId >= 0);
    tbFire.classList.toggle("on", fireBtnId >= 0);
    const full = stock >= ABSORB_MAX_STOCK;
    tbFire.classList.toggle("full", full);
    tbFire.textContent = full ? "奥義" : "放出";
}
// a phone held sideways shows the field small: suggest portrait once
if (IS_TOUCH) {
    const hint = document.getElementById("rotate-hint");
    if (hint && window.innerWidth > window.innerHeight && window.innerHeight < 500) {
        hint.hidden = false;
        setTimeout(() => (hint.hidden = true), 4000);
    }
}
// quality guard: if the game runs below ~48 fps for a while, step the quality down (never back up)
let slowFrames = 0,
    goodFrames = 0,
    qualityStep = 0;
function watchFrameRate(dt) {
    if (dt > 100 || paused) return; // tab switch / pause: not a speed problem
    if (dt > 21) slowFrames++;
    else goodFrames++;
    if (slowFrames + goodFrames < 90) return;
    if (slowFrames > 45 && qualityStep < 3) {
        qualityStep++;
        if (qualityStep === 1) lowFx = true;
        else {
            dprCap = qualityStep === 2 ? 1.5 : 1;
            layout();
        }
    }
    slowFrames = goodFrames = 0;
}

/* ---- main loop (fixed time step, about 60 updates per second) ---- */
checkConfig();
layout();
resetGame();
let accumulator = 0,
    lastTime = performance.now();
let lastDraw = 0;
function loop(now) {
    if (now - lastDraw < 10) {
        requestAnimationFrame(loop); // 120 Hz screens: draw at most ~60 times per second (saves battery and heat)
        return;
    }
    watchFrameRate(now - lastDraw);
    lastDraw = now;
    accumulator += Math.min(100, now - lastTime) * (aiPlay ? aiSpeed : 1); // the AI's play can be sped up
    lastTime = now;
    while (accumulator >= STEP_MS) {
        update();
        accumulator -= STEP_MS;
    }
    draw();
    syncTouchUI();
    requestAnimationFrame(loop);
}
loop(lastTime);
