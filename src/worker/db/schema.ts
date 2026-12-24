import { index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core'

export const trips = sqliteTable('trips', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** 旅行の期間（YYYY-MM-DD）と現地タイムゾーン（IANA）。未設定は null */
  startDate: text('start_date'),
  endDate: text('end_date'),
  timezone: text('timezone'),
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
    areaId: text('area_id'),
    categoryId: text('category_id'),
    /** 登録した端末の所有者メンバー。不明・既存の行は null */
    createdByMemberId: text('created_by_member_id'),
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
  /** コットのひとこと（定義済みメッセージID）と、出会った場所（エリアID）。古い抽選は null */
  messageId: text('message_id'),
  areaId: text('area_id'),
  /** 既存の支出への割り当て（バックフィル）で作られた行は 1 */
  backfilled: integer('backfilled'),
})

export const kotSeen = sqliteTable(
  'kot_seen',
  {
    memberId: text('member_id').notNull(),
    effectId: text('effect_id').notNull(),
    seenAt: text('seen_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.effectId] })],
)

export const milestones = sqliteTable(
  'milestones',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    key: text('key').notNull(),
    achievedAt: text('achieved_at').notNull(),
    memberId: text('member_id'),
    expenseId: text('expense_id'),
    meta: text('meta').notNull().default('{}'),
  },
  (t) => [unique('milestones_trip_key').on(t.tripId, t.key)],
)

export const pushDevices = sqliteTable(
  'push_devices',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    ownerMemberId: text('owner_member_id').notNull(),
    prefs: text('prefs').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    lastSeenAt: text('last_seen_at').notNull(),
  },
  (t) => [index('push_devices_trip_idx').on(t.tripId)],
)

export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    deviceId: text('device_id').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: text('created_at').notNull(),
    failureCount: integer('failure_count').notNull().default(0),
    lastSuccessAt: text('last_success_at'),
    lastFailureAt: text('last_failure_at'),
  },
  (t) => [index('push_subscriptions_device_idx').on(t.deviceId)],
)

export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id').notNull(),
    recipientMemberId: text('recipient_member_id').notNull(),
    actorMemberId: text('actor_member_id'),
    kind: text('kind', { enum: ['expense_added', 'expense_updated', 'expense_deleted', 'settlement_complete', 'milestone'] }).notNull(),
    expenseId: text('expense_id'),
    eventKey: text('event_key').notNull().unique(),
    title: text('title').notNull(),
    amountLine: text('amount_line'),
    body: text('body').notNull().default(''),
    reactionId: text('reaction_id'),
    createdAt: text('created_at').notNull(),
    readAt: text('read_at'),
  },
  (t) => [index('notifications_recipient_idx').on(t.recipientMemberId, t.createdAt)],
)

export const rateSettings = sqliteTable(
  'exchange_rate_settings',
  {
    tripId: text('trip_id').notNull(),
    currency: text('currency', { enum: ['EUR', 'CZK'] }).notNull(),
    rateMicro: integer('rate_micro').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.currency] })],
)

export const areas = sqliteTable('areas', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull(),
  kind: text('kind', { enum: ['country', 'city', 'common'] }).notNull(),
  parentId: text('parent_id'),
  name: text('name').notNull(),
  flag: text('flag'),
  note: text('note'),
  sortOrder: integer('sort_order').notNull().default(0),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
})

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull(),
  name: text('name').notNull(),
  emoji: text('emoji'),
  color: text('color').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
})

export const tags = sqliteTable('tags', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull(),
  name: text('name').notNull(),
  emoji: text('emoji'),
  sortOrder: integer('sort_order').notNull().default(0),
  archivedAt: text('archived_at'),
  lastUsedAt: text('last_used_at'),
  createdAt: text('created_at').notNull(),
})

export const expenseTags = sqliteTable(
  'expense_tags',
  {
    expenseId: text('expense_id').notNull(),
    tagId: text('tag_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.expenseId, t.tagId] })],
)
