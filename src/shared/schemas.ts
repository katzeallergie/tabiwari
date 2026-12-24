import { z } from 'zod'

const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日付の形式が不正です')
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d))
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  }, '存在しない日付です')

const uuid = z.string().uuid()
const money = z.number().int().min(1, '金額は1以上').max(999_999_999_999)

export const currencySchema = z.enum(['JPY', 'EUR', 'CZK'])
export const foreignCurrencySchema = z.enum(['EUR', 'CZK'])

export const expenseInputSchema = z.object({
  id: uuid,
  payerId: uuid,
  date: dateStr,
  title: z.string().max(100).default(''),
  method: z.enum(['card', 'cash', 'wallet']),
  walletId: uuid.nullable().default(null),
  currency: currencySchema,
  amount: money,
  confirmedJpy: z.number().int().min(0).max(999_999_999_999).nullable(),
  shares: z.record(z.string(), z.number().int().min(0).max(100)),
  /**
   * 分類。省略は「変更しない」（更新時）／未分類（新規時）。null は未分類にする。
   * 新規登録では categoryId が必須（API で検証）。同一旅行外のIDは拒否される。
   */
  areaId: uuid.nullable().optional(),
  categoryId: uuid.nullable().optional(),
  /** 省略は変更しない（更新時）。指定すると置き換え。重複は無視される */
  tagIds: z.array(uuid).max(20).optional(),
  /** 更新時のみ: 編集開始時のバージョン（同時編集の検知） */
  expectedVersion: z.number().int().min(1).optional(),
  /** 新規登録時のみ: 端末の現地時刻（0〜23）。コットの時間帯条件に使う。保存はしない */
  localHour: z.number().int().min(0).max(23).optional(),
})
export type ExpenseInput = z.infer<typeof expenseInputSchema>

export const exchangeInputSchema = z.object({
  id: uuid,
  ownerId: uuid,
  date: dateStr,
  jpyPaid: money,
  foreignAmount: money,
  currency: foreignCurrencySchema,
  sourceWalletId: uuid.nullable().default(null),
  memo: z.string().max(200).default(''),
  expectedVersion: z.number().int().min(1).optional(),
})
export type ExchangeInput = z.infer<typeof exchangeInputSchema>

export const confirmInputSchema = z.object({
  confirmedJpy: z.number().int().min(0).max(999_999_999_999).nullable(),
  expectedVersion: z.number().int().min(1),
})

export const walletInputSchema = z.object({
  id: uuid,
  name: z.string().trim().min(1, 'ウォレット名を入力してください').max(30),
})
export const walletRenameSchema = walletInputSchema.pick({ name: true })

export const tripInputSchema = z.object({ name: z.string().trim().min(1).max(60) })
export const memberInputSchema = z.object({ name: z.string().trim().min(1).max(30) })
export const rateInputSchema = z.object({
  rateMicro: z.number().int().min(1).max(99_999_999_999).nullable(),
})
export const loginSchema = z.object({ passcode: z.string().min(1).max(200) })

/** 負担割合: 全メンバーのIDが揃い、合計100であること */
export function validateShares(shares: Record<string, number>, memberIds: string[]): string | null {
  const keys = Object.keys(shares)
  if (keys.length !== memberIds.length || !memberIds.every((id) => id in shares)) {
    return '負担割合のメンバーが不正です'
  }
  const sum = Object.values(shares).reduce((a, b) => a + b, 0)
  return sum === 100 ? null : '負担割合の合計は100%にしてください'
}

// ---- 分類マスタ ----

const emojiStr = z.string().trim().max(16)
const nameStr = (label: string, max = 30) => z.string().trim().min(1, `${label}を入力してください`).max(max)
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, '色の形式が不正です')

export const areaInputSchema = z.discriminatedUnion('kind', [
  z.object({
    id: uuid,
    kind: z.literal('country'),
    name: nameStr('国名'),
    flag: emojiStr.min(1, '国旗を入力してください'),
    note: z.string().trim().max(60).nullable().optional(),
  }),
  z.object({
    id: uuid,
    kind: z.literal('city'),
    parentId: uuid,
    name: nameStr('都市名'),
    note: z.string().trim().max(60).nullable().optional(),
  }),
  z.object({ id: uuid, kind: z.literal('common') }),
])
export type AreaInput = z.infer<typeof areaInputSchema>

export const areaUpdateSchema = z
  .object({
    name: nameStr('名称'),
    flag: emojiStr.nullable(),
    note: z.string().trim().max(60).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, '変更内容がありません')

export const categoryInputSchema = z.object({
  id: uuid,
  name: nameStr('カテゴリ名'),
  emoji: emojiStr.nullable().optional(),
  color: colorSchema.nullable().optional(),
})
export const categoryUpdateSchema = z
  .object({ name: nameStr('カテゴリ名'), emoji: emojiStr.nullable(), color: colorSchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0, '変更内容がありません')

export const tagInputSchema = z.object({
  id: uuid,
  name: nameStr('タグ名'),
  emoji: emojiStr.nullable().optional(),
})
export const tagUpdateSchema = z
  .object({ name: nameStr('タグ名'), emoji: emojiStr.nullable() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, '変更内容がありません')

export const reorderSchema = z.object({ ids: z.array(uuid).min(1).max(200) })
export const archiveSchema = z.object({ archived: z.boolean() })

/** 一括分類。areaId: 省略=変更なし / null=解除。categoryId は設定のみ。タグは追加・解除 */
export const classifyInputSchema = z
  .object({
    ids: z.array(uuid).min(1).max(200),
    areaId: uuid.nullable().optional(),
    categoryId: uuid.optional(),
    addTagIds: z.array(uuid).max(20).optional(),
    removeTagIds: z.array(uuid).max(20).optional(),
  })
  .refine(
    (v) =>
      v.areaId !== undefined ||
      v.categoryId !== undefined ||
      (v.addTagIds?.length ?? 0) > 0 ||
      (v.removeTagIds?.length ?? 0) > 0,
    '変更内容がありません',
  )

/** POST /api/kot/seen */
export const kotSeenSchema = z.object({
  effectIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  memberId: z.string().min(1).max(64).optional(),
})
