import { fetchXPosts, readXTimelineConfig } from '~~/server/utils/x-timeline'
import type { XPostDto } from '~~/shared/types/x-post'

/** 自分の X のポスト（docs/18-mcp.md 18.6）。`from` / `to` は両端を含む。 */
export default defineEventHandler(async (event): Promise<XPostDto[]> => {
  const query = getQuery(event)
  const from = assertAppDate(query.from, '開始日')
  const to = assertAppDate(query.to, '終了日')
  if (from > to) {
    throw createError({ statusCode: 400, message: '開始日が終了日より後です' })
  }

  const config = readXTimelineConfig()
  if (!config) {
    throw createError({
      statusCode: 503,
      message: 'X の API が設定されていません（X_BEARER_TOKEN と X_USERNAME）',
    })
  }

  try {
    return await fetchXPosts(config, { from, to })
  } catch (e) {
    console.error('X のポストを取得できませんでした', e)
    throw createError({
      statusCode: 502,
      message: e instanceof Error ? e.message : 'X のポストを取得できませんでした',
    })
  }
})
