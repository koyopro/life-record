import { describe, expect, it } from 'vitest'
import { embedLinkImages, linkImageUrlsIn } from '~~/shared/utils/link-image-url'

/** 書き足した本文の URL を画像にする（docs/18-mcp.md 18.3）。 */

const X = 'https://x.com/xjuka/status/2137831855143673864?s=20'
const NOTE = 'https://note.com/xjuka/n/n6b3f3fbaa550'

describe('linkImageUrlsIn', () => {
  it('URL だけの行を拾い、文中・囲み済み・コードの中は拾わない', () => {
    const text = [X, ` ${NOTE}`, X, `参考: ${X}`, `[題 ${NOTE}]`, 'https://example.com'].join('\n')
    expect(linkImageUrlsIn(text)).toEqual([X, NOTE])
    expect(linkImageUrlsIn(`code:a.txt\n ${X}`)).toEqual([])
  })
})

describe('embedLinkImages', () => {
  it('字下げを残して置き換え、画像の無い URL とほかの行は変えない', () => {
    const text = `見出し\n ${X}\n${NOTE}\n\n 終わり `
    expect(embedLinkImages(text, new Map([[X, '/images/a.png']]))).toBe(
      `見出し\n [/images/a.png ${X}]\n${NOTE}\n\n 終わり `,
    )
  })
})
