import type { Exchange, Expense } from '../shared/types'
import type * as t from './db/schema'

export function rowToExpense(r: typeof t.expenses.$inferSelect, tagIds: string[] = []): Expense {
  return {
    id: r.id,
    payerId: r.payerId,
    date: r.date,
    title: r.title,
    method: r.method,
    walletId: r.walletId,
    currency: r.currency,
    amount: r.amount,
    confirmedJpy: r.confirmedJpy,
    shares: JSON.parse(r.shares) as Record<string, number>,
    areaId: r.areaId,
    categoryId: r.categoryId,
    tagIds,
    createdBy: r.createdByMemberId,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

export function rowToExchange(r: typeof t.exchanges.$inferSelect): Exchange {
  return {
    id: r.id,
    ownerId: r.ownerId,
    date: r.date,
    jpyPaid: r.jpyPaid,
    foreignAmount: r.foreignAmount,
    currency: r.currency,
    sourceWalletId: r.sourceWalletId,
    memo: r.memo,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}
