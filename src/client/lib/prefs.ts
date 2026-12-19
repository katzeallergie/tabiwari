import { useCallback, useEffect, useRef, useState } from 'react'
import type { Currency } from '@shared/money'
import type { PayMethod } from '@shared/types'

const K = {
  viewer: 'tabiwari.viewer',
  currency: 'tabiwari.lastCurrency',
  method: 'tabiwari.lastMethod',
  exchangeCurrency: 'tabiwari.lastExchangeCurrency',
  wallet: 'tabiwari.lastWallet',
  kotPlay: 'tabiwari.kotPlay',
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* プライベートモード等では保存できないが、動作は続ける */
  }
}

export const prefs = {
  getViewer: () => read(K.viewer),
  setViewer: (id: string) => write(K.viewer, id),
  getCurrency: (): Currency => {
    const v = read(K.currency)
    return v === 'EUR' || v === 'CZK' || v === 'JPY' ? v : 'EUR'
  },
  setCurrency: (c: Currency) => write(K.currency, c),
  getMethod: (): PayMethod => {
    const v = read(K.method)
    return v === 'cash' || v === 'wallet' ? v : 'card'
  },
  getWallet: () => read(K.wallet),
  setWallet: (id: string) => write(K.wallet, id),
  setMethod: (m: PayMethod) => write(K.method, m),
  getExchangeCurrency: (): 'EUR' | 'CZK' => (read(K.exchangeCurrency) === 'CZK' ? 'CZK' : 'EUR'),
  setExchangeCurrency: (c: 'EUR' | 'CZK') => write(K.exchangeCurrency, c),
  /** コットの演出を再生するか（この端末の設定。未設定はオン）。オフでも図鑑への発見は記録される */
  getKotPlay: (): boolean => read(K.kotPlay) !== '0',
  setKotPlay: (on: boolean) => write(K.kotPlay, on ? '1' : '0'),
}

/** 入力途中のデータを端末に一時保存するフック。保存成功後は clear() で破棄する。 */
export function useDraft<T extends object>(key: string, initial: () => T, enabled: boolean) {
  const [value, setValue] = useState<T>(() => {
    if (enabled) {
      const raw = read(key)
      if (raw) {
        try {
          return { ...initial(), ...(JSON.parse(raw) as T) }
        } catch {
          /* 壊れた下書きは捨てる */
        }
      }
    }
    return initial()
  })
  const [restored] = useState(() => enabled && read(key) !== null)
  const cleared = useRef(false)

  useEffect(() => {
    if (enabled && !cleared.current) write(key, JSON.stringify(value))
  }, [key, value, enabled])

  const clear = useCallback(() => {
    cleared.current = true
    write(key, null)
  }, [key])

  return { value, setValue, clear, restored }
}
