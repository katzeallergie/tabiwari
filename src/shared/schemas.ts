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
