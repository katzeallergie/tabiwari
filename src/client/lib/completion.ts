/**
 * 「この集計の更新は、自分の操作（未確定の確定入力・両替の登録など）が引き金か」を store に伝える印。
 * 削除・相手端末の更新・アプリ復帰時の再取得は印を付けないので、完了の演出が出ない。
 */
const OWN_ACTION_WINDOW_MS = 20_000
let ownUntil = 0

/** 自分の操作が成功した直後、集計を再取得する前に呼ぶ */
export function markOwnAction(): void {
  ownUntil = Date.now() + OWN_ACTION_WINDOW_MS
}

/** 集計の取得に成功したときに store が呼ぶ。印が有効なら消費して true（次の取得には持ち越さない） */
export function consumeOwnAction(): boolean {
  const ok = Date.now() <= ownUntil
  ownUntil = 0
  return ok
}

type Listener = () => void
const completionListeners = new Set<Listener>()

/** 「すべて確定しました」の演出が必要になったときに呼ばれる（store が発火する） */
export function onCompletion(listener: Listener): () => void {
  completionListeners.add(listener)
  return () => {
    completionListeners.delete(listener)
  }
}

export function emitCompletion(): void {
  completionListeners.forEach((l) => l())
}
