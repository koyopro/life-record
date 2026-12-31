import { randomUUID } from 'node:crypto'
import { objectKeyFor, presignUpload } from '~~/server/utils/s3'
import { XPostUnavailableError, screenshotXPost } from '~~/server/utils/x-post-screenshot'
import { extensionFor, type LinkImageDto } from '~~/shared/types/image'
import { xPostIdFromUrl } from '~~/shared/utils/x-post'

/**
 * 貼った URL のページを表す画像を用意し、S3 へ置く
 * （docs/11-scrapbox-notation.md 11.7「X のポスト」）。
 *
 * 画像の作り方は URL の種類ごとに違う（`sourceFor`）。保存はここで共通に行う。
 */
export default defineEventHandler(async (event): Promise<LinkImageDto> => {
  const payload = await readBody<{ url?: unknown }>(event)
  const source = typeof payload?.url === 'string' ? sourceFor(payload.url) : null
  if (!source) {
    throw createError({ statusCode: 400, message: '画像にできる URL ではありません' })
  }

  // 保存先が無いなら、作る前に分かるようにする（未設定ならここで 503）
  const fileName = `${randomUUID()}.${extensionFor(source.contentType)}`
  const uploadUrl = await presignUpload(objectKeyFor(fileName), source.contentType)

  try {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      body: Buffer.from(await source.load()),
      headers: { 'Content-Type': source.contentType },
    })
    if (!response.ok) throw new Error(`S3 への保存に失敗しました (${response.status})`)
  } catch (e) {
    if (e instanceof XPostUnavailableError) {
      throw createError({
        statusCode: 404,
        message: 'ポストを表示できないため、スクショにできませんでした',
      })
    }
    console.error('URL の画像を用意できませんでした', e)
    throw createError({ statusCode: 502, message: '画像を用意できませんでした' })
  }

  return { path: `/images/${fileName}` }
})

interface LinkImageSource {
  contentType: string
  load: () => Promise<Uint8Array>
}

/**
 * URL の種類ごとの、画像の作り方。扱わない URL なら null。
 *
 * 受け取った URL をそのまま開かない。X なら ID だけを使い、行き先は決まった
 * ホストに限る（任意のページを開かせる口にしないため）。
 */
function sourceFor(url: string): LinkImageSource | null {
  const xPostId = xPostIdFromUrl(url)
  if (xPostId) {
    return { contentType: 'image/png', load: () => screenshotXPost(xPostId) }
  }
  return null
}
