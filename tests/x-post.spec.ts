import { describe, expect, it } from 'vitest'
import { xPostIdFromUrl } from '~~/shared/utils/x-post'
import { caretAfterLinkImage, replaceWithLinkImage } from '~/utils/link-image'
import { imageUrlFromPaste } from '~/utils/paste-link'

/** X のポストのスクショ（docs/11-scrapbox-notation.md 11.7「X のポスト」）。 */

const URL_ = 'https://x.com/xjuka/status/2137831855143673864?SJ=PGCP&s=20'
const PATH = '/images/1cd32410-111a-47c0-8c63-436a42f376d6.png'
const NOTATION = `[${PATH} ${URL_}]`

describe('xPostIdFromUrl', () => {
  it.each([
    URL_,
    'https://twitter.com/xjuka/status/2137831855143673864',
    'https://mobile.twitter.com/xjuka/status/2137831855143673864/',
    'https://x.com/i/web/status/2137831855143673864',
    'https://x.com/xjuka/status/2137831855143673864/photo/1',
  ])('ポストの URL から ID を取り出す: %s', (url) => {
    expect(xPostIdFromUrl(url)).toBe('2137831855143673864')
  })

  it.each([
    'https://x.com/xjuka',
    'https://x.com/xjuka/status/abc',
    'https://x.com.example.com/xjuka/status/1',
    'https://example.com/?u=https://x.com/xjuka/status/1',
    `メモ ${URL_}`,
    `${URL_}\n${URL_}`,
  ])('それ以外は null: %s', (url) => {
    expect(xPostIdFromUrl(url)).toBeNull()
  })
})

describe('imageUrlFromPaste', () => {
  it('空の行に貼ったときだけ対象にする', () => {
    expect(imageUrlFromPaste(` ${URL_}\n`, '')).toBe(URL_)
    expect(imageUrlFromPaste(URL_, '参考:')).toBeNull()
  })
})

describe('replaceWithLinkImage', () => {
  it('URL を画像の記法に置き換え、字下げは残す', () => {
    expect(replaceWithLinkImage(['前', ` ${URL_}`, '後'], URL_, PATH, 1)?.lines).toEqual([
      '前',
      ` ${NOTATION}`,
      '後',
    ])
  })

  it('待つ間に行がずれても、後ろに書き足しても見つける', () => {
    expect(replaceWithLinkImage(['足した行', '', `${URL_} メモ`], URL_, PATH, 0)?.lines).toEqual([
      '足した行',
      '',
      `${NOTATION} メモ`,
    ])
  })

  it('同じ URL がいくつかあれば、貼った行に近いものを選ぶ', () => {
    expect(replaceWithLinkImage([URL_, '', URL_], URL_, PATH, 2)?.index).toBe(2)
  })

  it('消えた・囲まれた・別の URL になった・コードの中のものには触らない', () => {
    expect(replaceWithLinkImage(['メモ'], URL_, PATH, 0)).toBeNull()
    expect(replaceWithLinkImage([`[題 ${URL_}]`], URL_, PATH, 0)).toBeNull()
    expect(replaceWithLinkImage([`${URL_}1`], URL_, PATH, 0)).toBeNull()
    expect(replaceWithLinkImage(['code:a.txt', ` ${URL_}`], URL_, PATH, 1)).toBeNull()
  })
})

describe('caretAfterLinkImage', () => {
  const embed = replaceWithLinkImage([`${URL_} メモ`], URL_, PATH, 0)!

  it('貼ったままなら次の行へ、続きを書いていれば同じ文字に留める', () => {
    expect(caretAfterLinkImage({ index: 0, offset: URL_.length }, embed)).toEqual({ index: 1, offset: 0 })
    expect(caretAfterLinkImage({ index: 0, offset: URL_.length + 3 }, embed)).toEqual({
      index: 0,
      offset: NOTATION.length + 3,
    })
  })
})
