import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const trips = sqliteTable('trips', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
})

export const members = sqliteTable('members', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull(),
})

export const wallets = sqliteTable('wallets', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
})

export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    payerId: text('payer_id').notNull(),
    date: text('date').notNull(),
    title: text('title').notNull().default(''),
    method: text('method', { enum: ['card', 'cash', 'wallet'] }).notNull(),
    walletId: text('wallet_id'),
    currency: text('currency', { enum: ['JPY', 'EUR', 'CZK'] }).notNull(),
    amount: integer('amount').notNull(),
    confirmedJpy: integer('confirmed_jpy'),
    shares: text('shares').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('expenses_trip_date_idx').on(t.tripId, t.date)],
)

export const exchanges = sqliteTable(
  'currency_exchanges',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    ownerId: text('owner_id').notNull(),
    date: text('date').notNull(),
    jpyPaid: integer('jpy_paid').notNull(),
    foreignAmount: integer('foreign_amount').notNull(),
    currency: text('currency', { enum: ['EUR', 'CZK'] }).notNull(),
    sourceWalletId: text('source_wallet_id'),
    memo: text('memo').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('exchanges_trip_date_idx').on(t.tripId, t.date)],
)

/** コット図鑑の抽選結果。支出の内容は持たず、支出を削除しても残す（外部キーなし）。 */
export const kotDraws = sqliteTable('kot_draws', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  expenseId: text('expense_id').notNull().unique(),
  effectId: text('effect_id').notNull(),
  createdAt: text('created_at').notNull(),
})

export const rateSettings = sqliteTable(
  'exchange_rate_settings',
  {
    tripId: text('trip_id').notNull(),
    currency: text('currency', { enum: ['EUR', 'CZK'] }).notNull(),
    rateMicro: integer('rate_micro').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.currency] })],
)
