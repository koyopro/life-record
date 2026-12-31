import { IMAGE_MAX_BYTES, extensionFor, type LinkImageContent } from '~~/shared/types/image'

/**
 * note の記事の OGP 画像を取りに行く（docs/11-scrapbox-notation.md 11.7「note の記事」）。
 *
 * ブラウザからは別サイトのページを読めない（CORS）ので、サーバーで取る。
 */

/** 1回の取得を待つ時間。返ってこなければ諦めて、URL のまま残してもらう。 */
const FETCH_TIMEOUT_MS = 8000

const USER_AGENT = 'Mozilla/5.0 (compatible; LinkPreview/1.0)'

/** HTML から `og:image` の URL を取り出す。属性の順番と引用符の種類は問わない。 */
export function ogImageFrom(html: string): string | null {
  for (const [tag] of html.matchAll(/<meta\s(?:"[^"]*"|'[^']*'|[^"'>])*>/gi)) {
    if (attribute(tag, 'property') !== 'og:image') continue
    const content = attribute(tag, 'content')
    if (content) return content
  }
  return null
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
  const value = match?.[1] ?? match?.[2]
  return value === undefined ? null : value.replace(/&amp;/g, '&').trim()
}

/**
 * 画像を取りに行ってよい先か。
 *
 * ページに書かれた URL をそのまま信じると、サーバーから任意の場所へ
 * 取りに行けてしまう。note の画像の置き場所だけに絞る。
 */
export function isNoteImageUrl(value: string): boolean {
  if (!URL.canParse(value)) return false
  const { protocol, hostname } = new URL(value)
  return (
    protocol === 'https:' && (hostname === 'note.com' || hostname.endsWith('.st-note.com'))
  )
}

/** 記事の OGP 画像の中身。取れなければ例外（呼び出し側が URL のまま残す）。 */
export async function fetchOgImage(
  pageUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<LinkImageContent> {
  const page = await get(fetcher, pageUrl)
  const imageUrl = ogImageFrom(await page.text())
  if (!imageUrl || !isNoteImageUrl(imageUrl)) {
    throw new Error('OGP 画像が見つかりません')
  }

  const image = await get(fetcher, imageUrl)
  const contentType = (image.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
  if (!extensionFor(contentType)) throw new Error(`扱えない形式の画像です (${contentType})`)

  if (Number(image.headers.get('content-length')) > IMAGE_MAX_BYTES) {
    throw new Error('画像が大きすぎます')
  }
  const body = new Uint8Array(await image.arrayBuffer())
  if (body.byteLength > IMAGE_MAX_BYTES) throw new Error('画像が大きすぎます')

  return { body, contentType }
}

async function get(fetcher: typeof fetch, url: string): Promise<Response> {
  const response = await fetcher(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`取得に失敗しました (${response.status})`)
  return response
}
