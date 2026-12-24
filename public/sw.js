/*
 * 旅わりの Service Worker: Web Push の受信と通知タップだけを担当する。
 * - fetch ハンドラは持たない（認証済み API・支出の情報をキャッシュしない。通信はブラウザにそのまま任せる）
 * - push では必ず showNotification する（iOS は通知を出さない push を続けると購読を取り消す）
 */
'use strict'

const DEFAULT_TITLE = '旅わり'
const DEFAULT_BODY = '新しいお知らせがあります'
const ICON = '/icon-192.png'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

/** push の本文を読む。壊れていても null を返すだけで例外は投げない */
function readPayload(event) {
  if (!event.data) return null
  try {
    const v = event.data.json()
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}

function str(v, fallback) {
  return typeof v === 'string' && v.trim() !== '' ? v : fallback
}

/** タップ先は同じオリジンの URL だけ許す（それ以外はホーム） */
function safeUrl(raw) {
  try {
    const u = new URL(typeof raw === 'string' ? raw : '/', self.location.origin)
    return u.origin === self.location.origin ? u.href : new URL('/', self.location.origin).href
  } catch {
    return new URL('/', self.location.origin).href
  }
}

async function setBadge(unread) {
  if (typeof unread !== 'number' || !Number.isFinite(unread)) return
  try {
    if (unread > 0 && self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(unread)
    else if (self.navigator && self.navigator.clearAppBadge) await self.navigator.clearAppBadge()
  } catch {
    /* バッジ非対応・失敗は無視 */
  }
}

async function handlePush(event) {
  const p = readPayload(event)
  const title = str(p && p.title, DEFAULT_TITLE)
  const body = str(p && p.body, DEFAULT_BODY)
  const url = safeUrl(p && p.url)
  // 同じ通知 ID の再送は置き換える。ID がなければ種類ごとに 1 件へまとめる
  const tag = p && typeof p.notificationId === 'string' ? `n-${p.notificationId}` : `tabiwari-${str(p && p.kind, 'generic')}`
  await Promise.all([
    self.registration.showNotification(title, { body, icon: ICON, badge: ICON, tag, data: { url } }),
    setBadge(p && p.unread),
    // 開いているアプリには未読数を知らせる（ベルの更新用）
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) c.postMessage({ type: 'push', unread: p && typeof p.unread === 'number' ? p.unread : null })
    }),
  ])
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    handlePush(event).catch(() =>
      // 何があっても通知は 1 件出す
      self.registration.showNotification(DEFAULT_TITLE, { body: DEFAULT_BODY, icon: ICON }),
    ),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = safeUrl(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const mine = list.find((c) => new URL(c.url).origin === self.location.origin)
      if (mine) {
        try {
          await mine.focus()
        } catch {
          /* フォーカスできなくても遷移は伝える */
        }
        mine.postMessage({ type: 'navigate', url })
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})
