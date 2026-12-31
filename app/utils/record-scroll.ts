/**
 * 詳細画面の、ある日の作業記録へ直接移る（docs/03-functional-spec.md 3.3）。
 *
 * 日記の「この日にやったこと」から開いたときに、どの日の記録を見たいのかを
 * URL（`?date=`）で渡す。詳細側は開けたところでその記録まで送り、印は消す
 * （一覧から欄へ移るときの `?focus=` と同じ作り）。
 */
export function itemRecordPath(itemId: string, date: string): string {
  return `/items/${itemId}?date=${date}`
}

/** 送ったあと、位置を保ち続ける時間。 */
const HOLD_MS = 3000

/** 利用者が自分で動かし始めた合図。 */
const USER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * `target` を画面の上端まで送り、しばらくその位置を保つ。
 *
 * 送ったあとに上の記録の画像が読み込まれたり、サーバーから記録が届いたり
 * すると、目当ての記録が下へ押し流される。`container` の高さが変わったら
 * 送り直す。利用者が自分で動かし始めたら、すぐに手を引く。
 *
 * 返り値で途中でもやめられる（画面を離れるとき）。
 */
export function scrollToAndHold(target: HTMLElement, container: HTMLElement): () => void {
  const align = () => target.scrollIntoView({ block: 'start' })
  align()

  const observer = new ResizeObserver(align)
  observer.observe(container)

  const stop = () => {
    observer.disconnect()
    clearTimeout(timer)
    for (const name of USER_EVENTS) window.removeEventListener(name, stop, true)
  }
  const timer = setTimeout(stop, HOLD_MS)
  for (const name of USER_EVENTS) {
    window.addEventListener(name, stop, { capture: true, passive: true })
  }

  return stop
}
