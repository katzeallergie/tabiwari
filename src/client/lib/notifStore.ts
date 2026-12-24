/** 未読数（ベルとアプリアイコンのバッジ）を画面をまたいで共有する */
import { useSyncExternalStore } from 'react'
import type { PushConfig } from '@shared/push'
import { device, OWNER_EVENT } from './push'
import { applyBadge, notificationsApi, pushApi } from './pushClient'

let unread = 0
const listeners = new Set<() => void>()

export function setUnread(n: number): void {
  const v = Math.max(0, Math.floor(n))
  applyBadge(v)
  if (v === unread) return
  unread = v
  for (const l of listeners) l()
}

export function useUnread(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => unread,
  )
}

/** 未読数を取り直す。失敗しても表示は変えない */
export async function refreshUnread(memberId: string): Promise<void> {
  try {
    const r = await notificationsApi.list(memberId, null, 1)
    setUnread(r.unread)
  } catch {
    /* オフライン等 */
  }
}

let configP: Promise<PushConfig> | null = null
/** 通知の公開設定（1 回取れれば使い回す。失敗したら次回また取る） */
export function loadPushConfig(force = false): Promise<PushConfig> {
  if (!configP || force) {
    configP = pushApi.config().catch((e: unknown) => {
      configP = null
      throw e
    })
  }
  return configP
}

/** この端末の所有者（設定で変わったら再描画する） */
export function useDeviceOwner(): string | null {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(OWNER_EVENT, cb)
      return () => window.removeEventListener(OWNER_EVENT, cb)
    },
    () => device.owner(),
  )
}
