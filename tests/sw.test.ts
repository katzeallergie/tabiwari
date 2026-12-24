import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const SRC = readFileSync(path.resolve(import.meta.dirname, '../public/sw.js'), 'utf8')

interface Shown {
  title: string
  opts: { body?: string; tag?: string; icon?: string; data?: { url: string } }
}

/** public/sw.js を偽の ServiceWorkerGlobalScope の中で動かす */
function load(opts: { windows?: { url: string; focus?: () => Promise<void> }[] } = {}) {
  const handlers: Record<string, (e: unknown) => void> = {}
  const shown: Shown[] = []
  const badges: (number | 'clear')[] = []
  const opened: string[] = []
  const messages: unknown[] = []
  const windows = (opts.windows ?? []).map((w) => ({ url: w.url, focus: w.focus ?? (async () => undefined), postMessage: (m: unknown) => messages.push(m) }))
  const self = {
    location: { origin: 'https://tabiwari.test' },
    navigator: { setAppBadge: async (n: number) => void badges.push(n), clearAppBadge: async () => void badges.push('clear') },
    registration: { showNotification: async (title: string, o: Shown['opts']) => void shown.push({ title, opts: o }) },
    clients: { matchAll: async () => windows, openWindow: async (u: string) => void opened.push(u), claim: async () => undefined },
    skipWaiting: () => undefined,
    addEventListener: (t: string, f: (e: unknown) => void) => void (handlers[t] = f),
  }
  vm.runInNewContext(SRC, { self, URL, Promise, Number, console })
  const run = async (type: string, ev: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = []
    handlers[type]({ ...ev, waitUntil: (p: Promise<unknown>) => waits.push(p) })
    await Promise.all(waits)
  }
  return { handlers, shown, badges, opened, messages, run }
}

const pushEv = (data: string | null) => ({ data: data === null ? null : { json: () => JSON.parse(data) } })

describe('public/sw.js', () => {
  it('fetch ハンドラを持たない（API をキャッシュしない）', () => {
    const sw = load()
    expect(Object.keys(sw.handlers).sort()).toEqual(['activate', 'install', 'notificationclick', 'push'])
    expect(SRC).not.toMatch(/\bcaches\b/)
  })

  it('push: 本文どおりに通知を出し、バッジを更新する', async () => {
    const sw = load({ windows: [{ url: 'https://tabiwari.test/#/' }] })
    await sw.run('push', pushEv(JSON.stringify({ title: 'ちかがランチを追加しました', body: '€32.00', url: '/#/expense/e1', notificationId: 'n1', unread: 3, kind: 'expense_added' })))
    expect(sw.shown).toHaveLength(1)
    expect(sw.shown[0].title).toBe('ちかがランチを追加しました')
    expect(sw.shown[0].opts.tag).toBe('n-n1')
    expect(sw.shown[0].opts.icon).toBe('/icon-192.png')
    expect(sw.shown[0].opts.data?.url).toBe('https://tabiwari.test/#/expense/e1')
    expect(sw.badges).toEqual([3])
    expect(sw.messages).toEqual([{ type: 'push', unread: 3 }])
  })

  it('push: 未読 0 ならバッジを消す', async () => {
    const sw = load()
    await sw.run('push', pushEv(JSON.stringify({ title: 't', body: 'b', url: '/#/', notificationId: null, unread: 0, kind: 'test' })))
    expect(sw.badges).toEqual(['clear'])
    expect(sw.shown[0].opts.tag).toBe('tabiwari-test')
  })

  it.each([
    ['壊れた JSON', pushEv('{oops')],
    ['本文なし', pushEv(null)],
    ['JSON だが配列ではない型', pushEv('"text"')],
  ])('push: %s でも必ず汎用の通知を出す', async (_n, ev) => {
    const sw = load()
    await sw.run('push', ev)
    expect(sw.shown).toHaveLength(1)
    expect(sw.shown[0].title).toBe('旅わり')
    expect(sw.shown[0].opts.body).toBeTruthy()
  })

  it('push: 別オリジンの url はホームにする', async () => {
    const sw = load()
    await sw.run('push', pushEv(JSON.stringify({ title: 't', body: 'b', url: 'https://evil.example/x' })))
    expect(sw.shown[0].opts.data?.url).toBe('https://tabiwari.test/')
  })

  it('notificationclick: 開いているウィンドウがあれば focus して navigate を伝える', async () => {
    let focused = false
    const sw = load({ windows: [{ url: 'https://tabiwari.test/#/settings', focus: async () => void (focused = true) }] })
    let closed = false
    await sw.run('notificationclick', { notification: { close: () => void (closed = true), data: { url: 'https://tabiwari.test/#/expense/e1' } } })
    expect(closed && focused).toBe(true)
    expect(sw.messages).toEqual([{ type: 'navigate', url: 'https://tabiwari.test/#/expense/e1' }])
    expect(sw.opened).toEqual([])
  })

  it('notificationclick: ウィンドウが無ければ openWindow', async () => {
    const sw = load()
    await sw.run('notificationclick', { notification: { close: () => undefined, data: { url: 'https://tabiwari.test/#/expense/e1' } } })
    expect(sw.opened).toEqual(['https://tabiwari.test/#/expense/e1'])
  })
})
