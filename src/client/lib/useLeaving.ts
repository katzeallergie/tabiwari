import { useCallback, useState } from 'react'
import { useLoaded } from './store'

export interface Leaving {
  ids: ReadonlySet<string>
  /** 削除済みの行を畳み始める */
  begin: (id: string) => void
  /** 畳み終わった行を実データから消す（refresh してから leaving を外す） */
  finish: (ids: string[]) => Promise<void>
}

/** 削除した行を「畳むアニメ → refresh」の順で消すための状態 */
export function useLeaving(): Leaving {
  const { refresh } = useLoaded()
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())

  const begin = useCallback((id: string) => {
    setIds((s) => new Set(s).add(id))
  }, [])

  const finish = useCallback(
    async (done: string[]) => {
      await refresh()
      setIds((s) => {
        const next = new Set(s)
        done.forEach((id) => next.delete(id))
        return next
      })
    },
    [refresh],
  )

  return { ids, begin, finish }
}
