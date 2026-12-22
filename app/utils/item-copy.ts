import type { ItemDto } from '~~/shared/types/item'

/** タスクを指すものとして写せる種類。`id` は ID だけ、`url` はそのページの URL。 */
export type ItemReferenceKind = 'id' | 'url'

/** 操作の結果を伝えるときの名前。Item が持つ URL 欄と紛れないよう「ページの」を付ける。 */
export const ITEM_REFERENCE_LABELS: Record<ItemReferenceKind, string> = {
  id: 'ID',
  url: 'ページのURL',
}

/**
 * タスクを指す文字列（ID・ページの URL）を作る。
 *
 * ブラウザで開く・コーディングエージェントに渡す、といったアプリの外で使う
 * ためのもの。そのまま貼って使えるよう、余計な文字は付けず1行に1件だけ並べる。
 *
 * @param origin このアプリの置き場（`https://example.vercel.app`）
 */
export function composeItemReferenceText(
  items: Pick<ItemDto, 'id'>[],
  kind: ItemReferenceKind,
  origin: string,
): string {
  return items
    .map(({ id }) => (kind === 'id' ? id : `${origin}/items/${id}`))
    .join('\n')
}

/** コピーに要るのはこの2つだけ。ローカルの Item からも詳細からも渡せる。 */
type Copyable = Pick<ItemDto, 'title' | 'body'>

/**
 * クリップボードへ書く文字列を作る（`⌘ + C`）。
 *
 * 1件なら「1行目タイトル、2行目以降が本文」。追加の入力と同じ形なので
 * （docs/08-todo-management.md 8.5、buildItemDraft）、貼り直せば同じ内容の
 * タスクを作れる。
 *
 * 複数件はタイトルだけを並べる。本文まで混ぜるとどこまでが1件なのか
 * 読めなくなるため。
 */
export function composeItemCopyText(items: Copyable[]): string {
  if (items.length !== 1) return items.map((item) => item.title).join('\n')

  const [item] = items as [Copyable]
  // 行末の空白は貼り先で邪魔になるだけ。行頭は字下げとして意味を持つので残す
  const body = (item.body ?? '').replace(/\s+$/, '')
  return body ? `${item.title}\n${body}` : item.title
}
