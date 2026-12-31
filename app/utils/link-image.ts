import { parseScrapbox } from '~~/shared/utils/scrapbox/parse'
import type { Caret } from './caret-shift'

/**
 * 貼った URL を、そのページを表す画像に置き換える
 * （docs/11-scrapbox-notation.md 11.7「X のポスト」）。
 *
 * 画像の用意には何秒かかかるので、URL は先に本文へ入れておき、用意できてから
 * その URL を探して置き換える。貼った位置を追いかけるのではなく**文字を探す**
 * のは、待つ間に行が増減しても、URL が消されていても、正しく振る舞うため。
 */

export interface LinkImage {
  lines: string[]
  /** 置き換えた行。 */
  index: number
  /** 行の中身（行頭を除く）での、置き換えた範囲。 */
  start: number
  end: number
  /** 置き換えた後の記法の長さ。 */
  length: number
}

/**
 * 本文の中の URL を `[画像 URL]` に置き換える。見つからなければ null。
 *
 * 前後が空白か行の端のものだけを対象にする（待つ間に `[…]` で囲まれた・
 * 続きを打って別の URL になったものには触らない）。同じ URL がいくつか
 * あれば、貼った行（`near`）に近いものを選ぶ。
 */
export function replaceWithLinkImage(
  source: string[],
  url: string,
  path: string,
  near: number,
): LinkImage | null {
  const parsed = parseScrapbox(source.join('\n'))
  let found: { index: number; start: number } | null = null

  parsed.forEach((line, index) => {
    if (line.type === 'codeHeader' || line.type === 'codeBody') return
    const start = standaloneIndexOf(line.content, url)
    if (start < 0) return
    if (!found || Math.abs(index - near) < Math.abs(found.index - near)) {
      found = { index, start }
    }
  })
  if (!found) return null

  const { index, start } = found as { index: number; start: number }
  const line = parsed[index]!
  const end = start + url.length
  const notation = `[${path} ${url}]`
  const lines = [...source]
  lines[index] =
    line.prefix + line.content.slice(0, start) + notation + line.content.slice(end)

  return { lines, index, start, end, length: notation.length }
}

/** 前後が空白か端になっている `url` の位置。無ければ -1。 */
function standaloneIndexOf(content: string, url: string): number {
  let at = content.indexOf(url)
  while (at >= 0) {
    const before = content[at - 1]
    const after = content[at + url.length]
    if ((!before || /\s/.test(before)) && (!after || /\s/.test(after))) return at
    at = content.indexOf(url, at + 1)
  }
  return -1
}

/**
 * 置き換えた行を書いている人のカーソルを、どこへ移すか。
 *
 * 貼ったまま（URL の中か直後）にいるなら、画像を貼ったときと同じく次の行へ。
 * 後ろに続きを書いていたなら、同じ文字のところに留める。
 */
export function caretAfterLinkImage(caret: Caret, replaced: LinkImage): Caret {
  if (caret.index !== replaced.index || caret.offset < replaced.start) return caret
  if (caret.offset <= replaced.end) return { index: replaced.index + 1, offset: 0 }
  return {
    index: caret.index,
    offset: caret.offset - replaced.end + replaced.start + replaced.length,
  }
}
