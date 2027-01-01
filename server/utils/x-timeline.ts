import type { XPostDto } from '~~/shared/types/x-post'
import { shiftAppDate, toAppDate } from '~~/shared/utils/date'

/**
 * 自分の X のポストを、公式の API で引く（docs/18-mcp.md 18.6）。
 *
 * x.com の画面は、ログインしていないブラウザにはポストの一覧を出さない。
 * 読んだ件数に応じて課金されるので、自分のアカウント（`X_USERNAME`）に限り、
 * 返信とリポストは初めから除いて引く。
 */
const API_URL = 'https://api.x.com/2'
const FETCH_TIMEOUT_MS = 10_000

/** 1回に引く件数と、たどるページ数の上限。期間の指定を誤っても使いすぎないため。 */
const PAGE_SIZE = 100
const MAX_PAGES = 5

export interface XTimelineConfig {
  bearerToken: string
  username: string
}

/** 設定されていなければ null。 */
export function readXTimelineConfig(
  env: Record<string, string | undefined> = process.env,
): XTimelineConfig | null {
  const bearerToken = env.X_BEARER_TOKEN?.trim()
  const username = env.X_USERNAME?.trim().replace(/^@/, '')
  return bearerToken && username ? { bearerToken, username } : null
}

interface TimelinePage {
  data?: {
    id: string
    text: string
    created_at: string
    /** 長いポストの全文。`text` は途中で切れている。 */
    note_tweet?: { text: string }
  }[]
  meta?: { next_token?: string }
}

/** `from`〜`to`（両端を含む、日本時間）のポストを、古い順に返す。 */
export async function fetchXPosts(
  config: XTimelineConfig,
  { from, to }: { from: string; to: string },
  { fetcher = fetch, now = new Date() }: { fetcher?: typeof fetch; now?: Date } = {},
): Promise<XPostDto[]> {
  if (from > toAppDate(now)) return []

  const user = await get<{ data?: { id: string } }>(
    config,
    fetcher,
    `/users/by/username/${encodeURIComponent(config.username)}`,
  )
  if (!user.data) throw new Error(`X のユーザーが見つかりません (${config.username})`)

  const query = new URLSearchParams({
    exclude: 'replies,retweets',
    max_results: String(PAGE_SIZE),
    'tweet.fields': 'created_at,note_tweet',
    start_time: startOf(from).toISOString(),
  })
  // 先の時刻を渡すと断られるので、今日までなら付けない
  const end = startOf(shiftAppDate(to, 1))
  if (end < now) query.set('end_time', end.toISOString())

  const posts: XPostDto[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data = [], meta } = await get<TimelinePage>(
      config,
      fetcher,
      `/users/${user.data.id}/tweets?${query}`,
    )
    for (const post of data) {
      const date = toAppDate(new Date(post.created_at))
      // 端の時刻を含むかどうかを、X の側の数え方に任せない
      if (date < from || date > to) continue
      posts.push({
        url: `https://x.com/${config.username}/status/${post.id}`,
        date,
        createdAt: post.created_at,
        text: post.note_tweet?.text ?? post.text,
      })
    }
    if (!meta?.next_token) {
      return posts.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    }
    query.set('pagination_token', meta.next_token)
  }
  // 途中までを全部のように返さない
  throw new Error(`ポストが${PAGE_SIZE * MAX_PAGES}件を超えました。期間を短くしてください`)
}

function startOf(date: string): Date {
  return new Date(`${date}T00:00:00.000+09:00`)
}

async function get<T>(config: XTimelineConfig, fetcher: typeof fetch, path: string): Promise<T> {
  const response = await fetcher(API_URL + path, {
    headers: { Authorization: `Bearer ${config.bearerToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) {
    // 鍵の誤り・残高切れ・回数の上限を見分けられるよう、X の言い分を添える
    const detail = (await response.text().catch(() => '')).slice(0, 300)
    throw new Error(`X の API に断られました (${response.status}) ${detail}`.trim())
  }
  return (await response.json()) as T
}
