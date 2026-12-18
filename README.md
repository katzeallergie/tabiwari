# 旅わり（tabiwari）

カップル2人の海外旅行向け、支出管理・精算アプリ。旅行中は現地通貨のまま素早く記録し、帰国後に正確な日本円で精算する。

- 通貨: JPY / EUR / CZK（最終精算は JPY）
- 現金は **両替履歴の加重平均レート**、カードは **後日確定する請求額** で円換算
- 日本語UI・スマホファースト・PWA（ホーム画面に追加可）

## 構成

単一リポジトリ・単一 Worker・同一オリジン。

| 層 | 技術 |
| --- | --- |
| Frontend | React + Vite + TypeScript、Tailwind CSS v4、shadcn/ui 流のコンポーネント（`src/client/components/ui`） |
| Backend | Hono（`src/worker`）。静的ファイルは Workers Static Assets から配信し、`/api/*` だけ Worker が処理 |
| DB | Cloudflare D1 + Drizzle ORM（スキーマ `src/worker/db/schema.ts`、マイグレーション `migrations/`） |
| 検証 | Zod（`src/shared/schemas.ts` をクライアント・サーバーで共有） |
| 計算 | `src/shared/calc.ts`（精算・換算の純粋関数。クライアント・サーバー共通、テスト済み） |
| テスト | Vitest（計算の単体テスト + Miniflare 上の本物の D1 に対する API テスト） |

## ローカル開発

```bash
pnpm install
cp .dev.vars.example .dev.vars        # PASSCODE と SESSION_SECRET を適当な値にする（Git管理外）
pnpm db:migrate:local                 # ローカルD1にマイグレーション適用
pnpm dev                              # http://localhost:5173
```

| コマンド | 内容 |
| --- | --- |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | ESLint / 型チェック / Vitest |
| `pnpm build` | 本番ビルド（`dist/`） |
| `pnpm deploy` | ビルドして `wrangler deploy` |

## デプロイ手順（Cloudflare 無料枠）

最初の1回だけ必要な作業です。`wrangler login` 済み（または `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` を設定済み）の端末で行います。

```bash
pnpm install

# 1. D1 を作成し、表示された database_id を wrangler.jsonc の d1_databases[0].database_id に貼る
pnpm exec wrangler d1 create tabiwari

# 2. 本番DBにマイグレーション適用（テーブル作成 + 旅行名・メンバー名の初期値のみ。サンプル支出は入らない）
pnpm db:migrate:remote

# 3. Secret を登録（コマンドが値の入力を求める。値はソースにもログにも残らない）
openssl rand -base64 24 | tr -d '/+=' | tee /dev/stderr | pnpm exec wrangler secret put PASSCODE   # 共有パスコード（表示される値を2人で共有）
openssl rand -base64 48 | pnpm exec wrangler secret put SESSION_SECRET                               # セッション署名用の秘密鍵

# 4. ビルドしてデプロイ
pnpm deploy
```

デプロイ後に表示される `https://tabiwari.<アカウント>.workers.dev` を、2人のスマホで開いてください。
iPhone は Safari の共有ボタン →「ホーム画面に追加」。

> `wrangler secret put` は Worker が未デプロイだと確認を求めることがあります。その場合は先に `pnpm deploy`（Secret 未設定でも動作します。ログイン時に「認証設定が未完了」と表示されます）を実行してから Secret を登録してください。

パスコードを変えたいときは `wrangler secret put PASSCODE` をやり直します。`SESSION_SECRET` を変えると全端末がログアウトされます。

## 重要な仕様判断

- **認証**: 共有パスコード方式。パスコードと署名鍵は Worker Secret。ログイン成功で HMAC-SHA256 署名付きの Cookie（HttpOnly / Secure / SameSite=Strict、60日）を発行する。パスコードの照合は定数時間。全 `/api/*`（ログイン・ログアウト以外）で Cookie を検証する。
- **CSRF**: 更新系 API は SameSite=Strict に加え、カスタムヘッダー `X-Requested-With: tabiwari` と `Origin` の一致を要求する。
- **閲覧者（誰として見るか）**: localStorage に保存する表示上の視点であり、認可ではない。「自分/相手」はデータに持たず、メンバーIDと閲覧者IDから毎回導出する。
- **金額**: 最小単位の整数で保持（EUR/CZK は小数2桁、JPY は整数）。レートは「円/外貨1単位 × 10⁶」の整数。換算は BigInt で `金額 × 円 ÷ 外貨` を厳密計算し、1円単位で四捨五入（0.5は切り上げ）。浮動小数点は使わない。
- **負担額の端数**: 負担割合で切り捨てた残りを、メンバーの固定順（表示順）に、負担割合が0でないメンバーへ1円ずつ配る。各メンバーの負担額の合計は必ず対象額と一致する。
- **負担割合**: 5種類（50:50 / 60:40 / 40:60 / 各メンバーのみ負担）。支払者・閲覧者とは独立で、保存時はメンバーIDごとの割合（合計100）。
- **円換算の優先順位**: 日本円 → そのまま確定／外貨カード → 確定請求額 > 暫定レート（未設定なら換算待ち）／外貨現金 → 「支払者 × 通貨」の両替の加重平均レート（なければ換算待ち）。カードの暫定レートと現金の両替レートは完全に分離。
- **導出値は保存しない**: 現金の換算額・加重平均レート・精算結果は毎回、両替履歴と支出から計算する。両替の追加・編集・削除で、該当する全現金支出の換算額が自動で変わる。
- **精算の2系統**: 「確定・現金分」と「暫定カード分を含む」を並べて表示。暫定・換算待ちが残る間は「最終精算は未完了」と表示。換算待ちは円換算合計から除外し、件数と現地金額を明示する。
- **支出の確定額**: 金額・通貨・支払者・支払い方法を変更したのに古い確定額が残る場合は、画面が再入力を求め、サーバーも拒否する（422）。現金・日本円の支出は確定額を持たない（サーバーで強制）。
- **支払い日**: `YYYY-MM-DD` の文字列のまま保存・表示（タイムゾーン変換なし）。初期値は端末の現地日付。
- **二重登録防止**: 登録時にクライアントが UUID を発行し、サーバーは同じIDの再送を無視して既存の行を返す（冪等）。入力途中のデータは localStorage に下書き保存し、同じIDで再試行できる。保存成功後に破棄する。
- **同時編集**: 各行に `version` を持ち、更新・削除は編集開始時のバージョンを要求する。不一致なら 409 を返して上書きしない（画面に「最新の内容を読み込む」を出す）。削除の再送は成功扱い。
- **データ再取得**: 画面表示時、更新後、アプリ復帰（visibilitychange / focus）、オンライン復帰時に再取得する。
- **CSV**: UTF-8（BOM付き）。先頭が `= + - @` の文字列セルは先頭に `'` を付けて表計算の数式実行を防ぐ。

## 既知の制限

- ログインのブルートフォース対策は、失敗時の遅延（0.6秒）のみ。パスコードは16文字以上のランダム文字列にすること。必要なら Cloudflare のレート制限ルールを併用する。
- 旅行は1つ・メンバーは2人固定。メンバーの追加・削除は不可（名前の変更のみ）。
- オフライン時は入力の一時保存と再試行のみ（オフライン同期や Service Worker によるオフライン起動はなし。PWA は manifest とアイコンのみ）。
- 外部の為替 API は使わない。レートは手入力（カード暫定レート）と両替履歴のみ。
- 精算済みの履歴管理・現金残高管理・FIFO 原価計算は対象外。
