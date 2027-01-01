import { isNoteArticleUrl } from './note-article'
import { parseScrapbox } from './scrapbox/parse'
import { xPostIdFromUrl } from './x-post'

/**
 * 画像に置き換える URL（X のポスト・note の記事）の見分け
 * （docs/11-scrapbox-notation.md 11.7「X のポスト」「note の記事」）。
 *
 * 画面で貼ったときと、MCP で書き足したとき（docs/18-mcp.md 18.3）で同じ判定を使う。
 */
export function isLinkImageUrl(value: string): boolean {
  return xPostIdFromUrl(value) !== null || isNoteArticleUrl(value)
}

/** URL だけの行にある、画像に置き換える URL。同じものは1つにまとめる。 */
export function linkImageUrlsIn(text: string): string[] {
  const urls = new Set<string>()
  for (const line of parseScrapbox(text)) {
    const url = linkImageUrlOfLine(line)
    if (url) urls.add(url)
  }
  return [...urls]
}

/** URL だけの行を `[画像 URL]` に変える。`paths` に無い URL の行はそのまま残す。 */
export function embedLinkImages(text: string, paths: ReadonlyMap<string, string>): string {
  return parseScrapbox(text)
    .map((line) => {
      const url = linkImageUrlOfLine(line)
      const path = url && paths.get(url)
      return path ? `${line.prefix}[${path} ${url}]` : line.raw
    })
    .join('\n')
}

/** 文章の途中の URL とコードブロックの中は対象にしない（貼ったときと同じ）。 */
function linkImageUrlOfLine(line: ReturnType<typeof parseScrapbox>[number]): string | null {
  if (line.type === 'codeHeader' || line.type === 'codeBody') return null
  const value = line.content.trim()
  return isLinkImageUrl(value) ? value : null
}
