import { describe, expect, it } from 'vitest'
import { fetchOgImage, isNoteImageUrl, ogImageFrom } from '~~/server/utils/note-og-image'
import { parseScrapbox } from '~~/shared/utils/scrapbox/parse'
import { renderLine } from '~~/shared/utils/scrapbox/render'
import { imageUrlFromPaste } from '~/utils/paste-link'

/** note の記事の OGP 画像（docs/11-scrapbox-notation.md 11.7「note の記事」）。 */

const PAGE = 'https://note.com/xjuka/n/n6b3f3fbaa550'
const IMAGE =
  'https://assets.st-note.com/production/uploads/images/1/a.png?fit=bounds&quality=85&width=1280'
const META = `<meta data-n-head="ssr" property="og:image" content="${IMAGE.replaceAll('&', '&amp;')}">`

function fakeFetch(html: string, image: () => Response) {
  const urls: string[] = []
  const fetcher = (async (url: string) => {
    urls.push(url)
    return url === PAGE ? new Response(html) : image()
  }) as unknown as typeof fetch
  return { urls, fetcher }
}

const png = () => new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } })

describe('imageUrlFromPaste（note）', () => {
  it('空の行に記事の URL を貼ったら対象にする', () => {
    expect(imageUrlFromPaste(` ${PAGE}\n`, '')).toBe(PAGE)
    expect(imageUrlFromPaste(`${PAGE}?sub_rt=share_b`, '')).toBe(`${PAGE}?sub_rt=share_b`)
    expect(imageUrlFromPaste(PAGE, '記事:')).toBeNull()
  })

  it.each([
    'https://note.com/xjuka',
    'https://note.com.example.com/a/n/n1',
    'https://note.com@example.com/a/n/n1',
    `記事 ${PAGE}`,
  ])('記事以外は対象にしない: %s', (url) => {
    expect(imageUrlFromPaste(url, '')).toBeNull()
  })
})

describe('note の記事へのリンク画像の表示', () => {
  const path = '/images/1cd32410-111a-47c0-8c63-436a42f376d6.png'
  const render = (text: string) => renderLine(parseScrapbox(text)[0]!)

  it('リンク先が note の記事のときだけ小さく出す', () => {
    expect(render(`[${path} ${PAGE}]`)).toContain('sb-image--card')
    expect(render(`[${path} https://x.com/a/status/1]`)).not.toContain('sb-image--card')
    expect(render(`[${path}]`)).not.toContain('sb-image--card')
  })
})

describe('ogImageFrom', () => {
  it('og:image を取り出し、&amp; を戻す', () => {
    expect(ogImageFrom(`<head><meta property="og:title" content="a > b">${META}</head>`)).toBe(IMAGE)
  })

  it('属性の順番が逆でも、引用符が違っても取れる', () => {
    expect(ogImageFrom(`<meta content='https://x/a.png' property='og:image'/>`)).toBe(
      'https://x/a.png',
    )
  })

  it('og:image:width などは拾わない', () => {
    expect(ogImageFrom('<meta property="og:image:width" content="1280">')).toBeNull()
  })
})

describe('isNoteImageUrl', () => {
  it('note の画像の置き場所だけを通す', () => {
    expect(isNoteImageUrl(IMAGE)).toBe(true)
    expect(isNoteImageUrl('http://169.254.169.254/latest')).toBe(false)
    expect(isNoteImageUrl('https://st-note.com.example.com/a.png')).toBe(false)
    expect(isNoteImageUrl('/a.png')).toBe(false)
  })
})

describe('fetchOgImage', () => {
  it('記事から画像の URL を引き、中身を返す', async () => {
    const { fetcher, urls } = fakeFetch(META, png)
    const image = await fetchOgImage(PAGE, fetcher)
    expect(urls).toEqual([PAGE, IMAGE])
    expect(image).toMatchObject({ contentType: 'image/png' })
    expect(image.body).toHaveLength(2)
  })

  it('許していない先の画像は取りに行かない', async () => {
    const { fetcher, urls } = fakeFetch(
      '<meta property="og:image" content="https://example.com/a.png">',
      png,
    )
    await expect(fetchOgImage(PAGE, fetcher)).rejects.toThrow()
    expect(urls).toEqual([PAGE])
  })

  it('画像でないもの・大きすぎるもの・失敗は例外にする', async () => {
    const run = (r: () => Response) => fetchOgImage(PAGE, fakeFetch(META, r).fetcher)
    await expect(run(() => new Response('x', { headers: { 'content-type': 'text/html' } }))).rejects.toThrow()
    await expect(
      run(
        () =>
          new Response(new Uint8Array(6 * 1024 * 1024), { headers: { 'content-type': 'image/png' } }),
      ),
    ).rejects.toThrow()
    await expect(run(() => new Response('', { status: 404 }))).rejects.toThrow()
  })
})
