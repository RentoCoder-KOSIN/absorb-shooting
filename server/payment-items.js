"use strict";

// Add future one-time paid features here. The catalogue is empty until an item
// is deliberately added; checkout and entitlements are shared in payments.js.
// Example: { id: "extra_mode", name: "Extra Mode", description: "...", kind: "mode", price_jpy: 500 }
const PAYMENT_ITEMS = [];

// Keep purchase history and entitlements, but stop listing the retired beta item.
const RETIRED_ITEM_IDS = ["ultra_mode"];

module.exports = { PAYMENT_ITEMS, RETIRED_ITEM_IDS };
