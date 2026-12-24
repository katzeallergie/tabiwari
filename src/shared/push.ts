/** Web Push・通知履歴の API 契約（クライアントとサーバー共有） */
import { z } from 'zod'

/** 端末ごとの通知設定 */
export interface PushPrefs {
  /** 支出の追加 */
  notifyAdded: boolean
  /** 支出の変更（金額・通貨・支払者・負担割合）と削除 */
  notifyChanged: boolean
  /** 精算完了（未確定がすべて確定した） */
  notifySettled: boolean
  /** 自分の操作も通知する */
  notifySelf: boolean
  /** 通知に金額を表示する */
  showAmount: boolean
  /** 通知にコットのひとことを表示する */
  showReaction: boolean
}

export const DEFAULT_PUSH_PREFS: PushPrefs = {
  notifyAdded: true,
  notifyChanged: true,
  notifySettled: true,
  notifySelf: false,
  showAmount: true,
  showReaction: true,
}

export const pushPrefsPatchSchema = z
  .object({
    notifyAdded: z.boolean(),
    notifyChanged: z.boolean(),
    notifySettled: z.boolean(),
    notifySelf: z.boolean(),
    showAmount: z.boolean(),
    showReaction: z.boolean(),
  })
  .partial()

/** 保存済みの JSON（壊れていても既定値に戻す）から設定を復元する */
export function parsePushPrefs(raw: string | null | undefined): PushPrefs {
  let obj: unknown
  try {
    obj = raw ? JSON.parse(raw) : {}
  } catch {
    obj = {}
  }
  const r = pushPrefsPatchSchema.safeParse(obj)
  return { ...DEFAULT_PUSH_PREFS, ...(r.success ? r.data : {}) }
}

const uuid = z.string().uuid()

export const deviceInputSchema = z.object({ deviceId: uuid, ownerMemberId: uuid, prefs: pushPrefsPatchSchema.optional() })
export const subscribeInputSchema = z.object({
  deviceId: uuid,
  subscription: z.object({
    endpoint: z.string().url().max(2048),
    keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(20).max(30) }),
  }),
})
export const unsubscribeInputSchema = z.object({ endpoint: z.string().url().max(2048) })
export const pushTestInputSchema = z.object({ deviceId: uuid })
export const notificationReadSchema = z
  .object({ ids: z.array(z.string().uuid()).max(200).optional(), all: z.literal(true).optional(), memberId: uuid.optional() })
  .refine((v) => (v.ids !== undefined && v.ids.length > 0) !== (v.all === true), { message: 'ids か all のどちらか一方を指定してください' })

/** GET /api/push/config */
export interface PushConfig {
  /** VAPID 公開鍵（base64url）。未設定なら空文字 */
  publicKey: string
  /** サーバーが送信できる状態か（公開鍵・秘密鍵がそろっている） */
  configured: boolean
}

/** PUT /api/push/device, GET /api/push/device/:id */
export interface PushDevice {
  deviceId: string
  ownerMemberId: string
  prefs: PushPrefs
  /** この端末に購読が登録されているか */
  subscribed: boolean
}

export type NotificationKind = 'expense_added' | 'expense_updated' | 'expense_deleted' | 'settlement_complete' | 'milestone'

export interface NotificationItem {
  id: string
  kind: NotificationKind
  /** 関連する支出（削除済みでも ID は残る）。精算完了では null のことがある */
  expenseId: string | null
  /** 操作したメンバー。判定できなかったときは null（「だれかが」） */
  actorMemberId: string | null
  title: string
  /** 履歴用の本文（金額の行 + ひとこと）。設定の「金額/ひとこと表示」は反映しない */
  body: string
  /** 金額の行だけ（なければ null） */
  amountLine: string | null
  reactionId: string | null
  reactionText: string | null
  /** 同じ支出の抽選結果（コットの演出ID）。通知から開いて再生するとき用。なければ null */
  kotEffectId: string | null
  createdAt: string
  readAt: string | null
  /** kind が milestone のときのマイルストーンのキー（例 `count:10`）。それ以外は無い/null */
  milestoneKey?: string | null
  /** タップ先: `/#/expense/:id`（削除・精算完了は `/#/`） */
  url: string
}

/** GET /api/notifications */
export interface NotificationList {
  memberId: string
  items: NotificationItem[]
  /** このメンバーの未読件数（ページングに関係なく全体） */
  unread: number
  /** 次のページを取る cursor。なければ null */
  nextCursor: string | null
}

/** Service Worker が受け取る push の本文（JSON） */
export interface PushPayload {
  title: string
  body: string
  url: string
  /** テスト通知では null */
  notificationId: string | null
  /** 受信者メンバーの未読件数（アプリのバッジ用） */
  unread: number
  kind: NotificationKind | 'test'
}
