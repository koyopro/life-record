// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fetchXPosts, readXTimelineConfig } from '~~/server/utils/x-timeline'

/** 自分の X のポスト（docs/18-mcp.md 18.6）。 */

const config = { bearerToken: 'token', username: 'xjuka' }
const now = new Date('2027-01-01T16:00:00+09:00')
const USER = { data: { id: '42' } }

/** 応答を順に返し、呼ばれた URL を控える。 */
function fakeFetch(...responses: (object | Response)[]) {
  const urls: URL[] = []
  const fetcher = (async (input: string) => {
    urls.push(new URL(input))
    const next = responses.shift()!
    return next instanceof Response ? next : Response.json(next)
  }) as unknown as typeof fetch
  return { fetcher, urls }
}

describe('fetchXPosts', () => {
  it('日本時間の期間で引き、ページをたどって古い順に返す', async () => {
    const { fetcher, urls } = fakeFetch(
      USER,
      {
        data: [
          { id: '3', text: '途中まで…', note_tweet: { text: '長い全文' }, created_at: '2026-12-31T08:15:00.000Z' },
          // 日本時間では 1/1
          { id: '9', text: '範囲の外', created_at: '2026-12-31T15:00:00.000Z' },
        ],
        meta: { next_token: 'next' },
      },
      { data: [{ id: '1', text: '朝', created_at: '2026-12-30T15:00:00.000Z' }], meta: {} },
    )
    const posts = await fetchXPosts(config, { from: '2026-12-31', to: '2026-12-31' }, { fetcher, now })

    expect(posts).toEqual([
      { url: 'https://x.com/xjuka/status/1', date: '2026-12-31', createdAt: '2026-12-30T15:00:00.000Z', text: '朝' },
      { url: 'https://x.com/xjuka/status/3', date: '2026-12-31', createdAt: '2026-12-31T08:15:00.000Z', text: '長い全文' },
    ])
    expect(urls.map((u) => u.pathname)).toEqual([
      '/2/users/by/username/xjuka',
      '/2/users/42/tweets',
      '/2/users/42/tweets',
    ])
    expect(Object.fromEntries(urls[1]!.searchParams)).toMatchObject({
      exclude: 'replies,retweets',
      start_time: '2026-12-30T15:00:00.000Z',
      end_time: '2026-12-31T15:00:00.000Z',
    })
    expect(urls[2]!.searchParams.get('pagination_token')).toBe('next')
  })

  it('今日までなら終わりの時刻を付けず、ポストが無ければ空を返す', async () => {
    const { fetcher, urls } = fakeFetch(USER, { meta: {} })
    expect(await fetchXPosts(config, { from: '2027-01-01', to: '2027-01-01' }, { fetcher, now })).toEqual([])
    expect(urls[1]!.searchParams.has('end_time')).toBe(false)
  })

  it('先の日付なら X へ訊きに行かない', async () => {
    const { fetcher, urls } = fakeFetch()
    expect(await fetchXPosts(config, { from: '2027-01-02', to: '2027-01-03' }, { fetcher, now })).toEqual([])
    expect(urls).toEqual([])
  })

  it('断られたら理由つきで、多すぎたら途中までを返さず失敗する', async () => {
    const range = { from: '2026-12-31', to: '2026-12-31' }
    const refused = fakeFetch(new Response('CreditsDepleted', { status: 402 }))
    await expect(fetchXPosts(config, range, { fetcher: refused.fetcher, now })).rejects.toThrow(
      /402.*CreditsDepleted/,
    )
    const endless = fakeFetch(USER, ...Array.from({ length: 5 }, () => ({ meta: { next_token: 'n' } })))
    await expect(fetchXPosts(config, range, { fetcher: endless.fetcher, now })).rejects.toThrow('500件')
  })
})

describe('readXTimelineConfig', () => {
  it('両方そろったときだけ使い、@ は落とす', () => {
    expect(readXTimelineConfig({ X_BEARER_TOKEN: 't', X_USERNAME: '@xjuka' })).toEqual({
      bearerToken: 't',
      username: 'xjuka',
    })
    expect(readXTimelineConfig({ X_BEARER_TOKEN: 't' })).toBeNull()
  })
})
