# archive/ — 今は配信していない、でも残しておくもの

ここにあるものは **サーバーから配信されません**（`/beta` は廃止）。後で使うかもしれない弾・攻撃・購入画面を、そのままの形で置いてあります。

## archive/beta/ — 旧 /beta の中身（そのまま）

| ファイル | 中身 |
| --- | --- |
| `ultra-data.js` | 超理不尽モードの技名（全10形態 × 100技 = 1000技） |
| `ultra.js` | 超理不尽モードの本体。技名のキーワードから「予告 → 発射 → 変化」の攻撃を組み立てる（公平性ルールもここ） |
| `config.js` | ベータ用の設定。弾の種類（`BULLET_TYPES`）・攻撃パターン・`いろんな攻撃` など。**/play の `config.js` との差は主に吸収システム（`ABSORB_*`）の有無** |
| `script.js` | ベータのゲーム本体（`ultra.js` を読み込む版） |
| `index.html` | ベータのページ（読み込み順は `config.js` → `ultra-data.js` → `ultra.js` → `script.js`） |
| `shop.js` | 購入画面（ログイン / 新規登録 → 購入 → Stripe）。`Shop.open()` で開く |
| `scoring.js` | /play の `public/scoring.js` と同一のコピー |
| `tools/ultra-test.js` | 全1000技の検査（例外・予告0.7秒・数の上限・長さ）。`node archive/beta/tools/ultra-test.js` |
| `tools/ultra-oracle.js` | 上のテストが読み込む「予告を見て先に動く」ボット（`--oracle`） |

### 気をつけること
- **この `beta/` は、吸収システムを入れる前の古い版**。自機は自動連射で、玉は `double`（被ダメージ2倍）。/play の `swap`・吸収・放出・雑魚とバリアは入っていない。
- ベータ専用だった「いろんな攻撃」（16種の練習）は、すでに `/play` の練習モードに入っている。
- 超理不尽モードを /play に持っていくなら、1000技の弾を `SOFT_BULLET_TYPES`（吸える弾 / 吸えない弾）に分類し直す必要がある（/play の弾は「水色=吸える」「ピンク=吸えない」）。

## 課金を付け直すとき（別のモード・別の商品でも同じ）

課金の仕組みは**サーバーに残してある**（消していない）。ゲーム側の入口だけが無い状態。

残っているもの（`server/`）:
- `payments.js` … アカウント・商品・Stripe Checkout・Webhook・購入履歴・鍵（`gate(itemId)`）。`server.js` が起動時に `payments.register(app)` している
- `tools/payments-test.js` … 課金のサーバー側テスト（変更したら必ず通す）
- `site/legal/` … 利用規約・プライバシー・特商法表記

付け直す手順:
1. **商品を決める**。商品は `game_items` の行（`ultra_mode` が既定の1件）。別の商品にするなら `payments.js` の既定商品と `ITEM_ID`（`shop.js`）を変える。価格は管理API `POST /api/admin/item`（`README.md` の課金の章）。
2. **購入画面を出す**。`archive/beta/shop.js` を `public/` に移して `FILES` ではなく専用の配信に加え、`/play` の `index.html` で読み込み、メニューの項目から `Shop.open()` を呼ぶ。
3. **有料の中身に鍵をかける**。有料のファイルは `server.js` で `payments.gate("商品ID")` を付けて配る（昔の `/beta/ultra.js` の配り方）。**鍵はクライアント側で判定しない**。
   ```js
   app.get("/premium.js", payments.gate("商品ID"), (req, res) => res.sendFile(...));
   ```
4. **決済後の戻り先**。`PAYMENTS_RETURN_PATH`（環境変数。既定 `/play`）に `?purchase=success` / `?purchase=cancel` が付いて戻ってくる。
5. 環境変数（`STRIPE_SECRET_KEY` `STRIPE_WEBHOOK_SECRET` `PUBLIC_BASE_URL`）を設定し、**`render.yaml` の `PAYMENTS_DISABLED=1` を外す**（これが 1 の間は課金が止まり、`gate` は全員に開放される）。
6. `node tools/payments-test.js` を通し、README の「本番に出す前に」のチェックリストをやる。
