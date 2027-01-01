import { describe, expect, it } from 'vitest'
import { retrospectiveNote } from '../shared/utils/diary-month'

function item(createdAt: string, note: string | null, tags = ['振り返り']) {
  return { createdAt, note, tags }
}

const HEADINGS = [
  '仕事',
  'インプット',
  '囲碁',
  '個人開発',
  '健康',
  '生活改善',
  '外出',
  '[[変えたいこと・所感]]',
  '[/diary/month/2026-12]',
].join('\n\n')

describe('retrospectiveNote', () => {
  it('見出しを並べ、最後にその月へのリンクを置く', () => {
    expect(retrospectiveNote('2026-12', [])).toBe(HEADINGS)
  })

  it('直近の振り返りから、アイコンの見出しを順番どおり引き継ぐ', () => {
    const items = [
      item('2026-10-31T00:00:00.000Z', ':old:\n 書いたこと'),
      item('2026-11-30T00:00:00.000Z', ':foo: \n 書いたこと\n :baz:\n:bar: と出かけた\n:bar:\n\n仕事'),
    ]
    expect(retrospectiveNote('2026-12', items)).toBe(`:foo:\n:bar:\n\n${HEADINGS}`)
  })

  it('アイコンの見出しが無い振り返りと、ほかのタスクは飛ばす', () => {
    const items = [
      item('2026-11-30T00:00:00.000Z', ':foo:'),
      item('2026-12-31T00:00:00.000Z', '[/diary/month/2026-12]'),
      item('2026-12-31T01:00:00.000Z', null),
      item('2026-12-31T02:00:00.000Z', ':other:', ['外']),
    ]
    expect(retrospectiveNote('2026-12', items)).toBe(`:foo:\n\n${HEADINGS}`)
  })
})
