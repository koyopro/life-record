import { randomUUID } from 'node:crypto'
import { fetchOgImage } from '~~/server/utils/note-og-image'
import { assertStorageConfigured, objectKeyFor, presignUpload } from '~~/server/utils/s3'
import { XPostUnavailableError, screenshotXPost } from '~~/server/utils/x-post-screenshot'
import { extensionFor, type LinkImageContent, type LinkImageDto } from '~~/shared/types/image'
import { isNoteArticleUrl } from '~~/shared/utils/note-article'
import { xPostIdFromUrl } from '~~/shared/utils/x-post'

/**
 * 貼った URL のページを表す画像を用意し、S3 へ置く
 * （docs/11-scrapbox-notation.md 11.7「X のポスト」「note の記事」）。
 *
 * 画像の作り方は URL の種類ごとに違う（`sourceFor`）。保存はここで共通に行う。
 */
export default defineEventHandler(async (event): Promise<LinkImageDto> => {
  const payload = await readBody<{ url?: unknown }>(event)
  const load = typeof payload?.url === 'string' ? sourceFor(payload.url) : null
  if (!load) {
    throw createError({ statusCode: 400, message: '画像にできる URL ではありません' })
  }

  // 保存先が無いなら、作る前に分かるようにする（未設定ならここで 503）
  assertStorageConfigured()

  let fileName: string
  try {
    const { body, contentType } = await load()
    fileName = `${randomUUID()}.${extensionFor(contentType)}`
    const uploadUrl = await presignUpload(objectKeyFor(fileName), contentType)
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      body: Buffer.from(body),
      headers: { 'Content-Type': contentType },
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

type LinkImageSource = () => Promise<LinkImageContent>

/**
 * URL の種類ごとの、画像の作り方。扱わない URL なら null。
 *
 * 受け取った URL をそのまま開かない。X なら ID だけを使い、note なら記事の
 * URL と note の画像の置き場所だけを通す（任意のページを開かせる口にしないため）。
 */
function sourceFor(url: string): LinkImageSource | null {
  const xPostId = xPostIdFromUrl(url)
  if (xPostId) {
    return async () => ({ body: await screenshotXPost(xPostId), contentType: 'image/png' })
  }
  if (isNoteArticleUrl(url)) return () => fetchOgImage(url)
  return null
}
