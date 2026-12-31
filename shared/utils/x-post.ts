/**
 * X（旧 Twitter）のポストの URL（docs/11-scrapbox-notation.md 11.7「X のポスト」）。
 *
 * 画面（貼ったものがポストか）とサーバー（どのポストを撮るか）で同じ判定を使う。
 */

const X_HOSTS = [
  'x.com',
  'www.x.com',
  'mobile.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
]

/** `/<ユーザー>/status/<ID>` と `/i/web/status/<ID>`。後ろの `/photo/1` などは問わない。 */
const POST_PATH = /^\/(?:i\/web|[^/]+)\/status(?:es)?\/(\d{1,20})(?:\/|$)/

/** ポストの URL なら、その ID を返す。違えば null。 */
export function xPostIdFromUrl(value: string): string | null {
  const trimmed = value.trim()
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null

  try {
    const url = new URL(trimmed)
    if (!X_HOSTS.includes(url.hostname)) return null
    return POST_PATH.exec(url.pathname)?.[1] ?? null
  } catch {
    return null
  }
}
