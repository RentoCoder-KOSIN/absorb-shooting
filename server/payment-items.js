"use strict";

// One-time paid items (買い切り). Checkout and entitlements are shared in payments.js.
// Adding an item here only adds a row to game_items the next time the server starts (existing rows are never overwritten:
// change a price later with POST /api/admin/item). Items are cosmetic or convenience only: nothing here changes
// the ranking rules.
//   kind "skin" ... a ship colour (the game draws it on the buyer's own screen: see SKINS in public/script.js)
//   kind "pass" ... meddle_pass: a spectator may send 邪魔玉 more often (the server checks it: server/realtime.js)
// The colours avoid the bullet colours (cyan = absorbable, pink = not absorbable) so the ship never hides among bullets.
const PAYMENT_ITEMS = [
    { id: "skin_gold", name: "自機スキン: ゴールド", description: "自機が金色になります（見た目だけ・買い切り）", kind: "skin", price_jpy: 300 },
    { id: "skin_lime", name: "自機スキン: ライム", description: "自機が黄緑色になります（見た目だけ・買い切り）", kind: "skin", price_jpy: 300 },
    { id: "skin_violet", name: "自機スキン: バイオレット", description: "自機が紫がかった色になります（見た目だけ・買い切り）", kind: "skin", price_jpy: 300 },
    { id: "meddle_pass", name: "邪魔玉パス", description: "観戦中に、偽玉・暗闇・煽りを送れる間隔が 8秒 → 3秒 になります（買い切り）", kind: "pass", price_jpy: 500 },
];

// Keep purchase history and entitlements, but stop listing / selling the retired beta item.
const RETIRED_ITEM_IDS = ["ultra_mode"];

module.exports = { PAYMENT_ITEMS, RETIRED_ITEM_IDS };
