import { useEffect } from 'react'
import { useLocation } from 'wouter'
import { loadPushConfig, useDeviceOwner, refreshUnread, setUnread } from '@/lib/notifStore'
import { recipientOf, urlToHashRoute } from '@/lib/push'
import { reconcile, registerServiceWorker } from '@/lib/pushClient'
import { useStore } from '@/lib/store'

/** 画面を持たない常駐部品: Service Worker の登録、通知タップでの遷移、購読の整合、未読バッジの更新 */
export function PushBootstrap() {
  const { state, viewerId } = useStore()
  const [, navigate] = useLocation()
  const memberIds = state?.members.map((m) => m.id).join(',') ?? ''
  const owner = useDeviceOwner()
  const memberId = recipientOf(owner, viewerId, memberIds ? memberIds.split(',') : [])

  useEffect(() => {
    registerServiceWorker()
    if (!('serviceWorker' in navigator)) return
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: unknown; unread?: unknown } | null
      if (d?.type === 'navigate') navigate(urlToHashRoute(d.url, window.location.origin))
      else if (d?.type === 'push' && typeof d.unread === 'number') setUnread(d.unread)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [navigate])

  // 起動時の整合（所有者・購読）
  useEffect(() => {
    if (!memberIds) return
    void loadPushConfig()
      .then((c) => reconcile(c.publicKey || null))
      .catch(() => undefined)
  }, [memberIds, owner])

  // 未読数: 起動・復帰・オンライン復帰・対象メンバーの変更
  useEffect(() => {
    if (!memberId) return
    const run = () => void refreshUnread(memberId)
    run()
    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', run)
    window.addEventListener('online', run)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', run)
      window.removeEventListener('online', run)
    }
  }, [memberId])

  return null
}
