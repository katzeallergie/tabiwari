import { defineConfig } from 'drizzle-kit'

// スキーマ定義の正本は src/worker/db/schema.ts。マイグレーションSQLは migrations/ を手書きで管理し、
// wrangler d1 migrations apply で適用する（drizzle-kit generate の出力先と揃えている）。
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/worker/db/schema.ts',
  out: './migrations',
})
