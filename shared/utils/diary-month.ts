/**
 * 月のページのアドレス（docs/11-scrapbox-notation.md 11.11）。
 *
 * `/diary/2026-09` にはしない。日付のリンク `/diary/2026-09-01` の前方一致に
 * なるため、この月を指しているものを本文から引く（バックリンク）ときに、
 * その月の日記リンクまで巻き込んでしまう。`month/` を挟むと、後ろに何も
 * 続かない形になり、部分一致のままで正しく引ける。
 *
 * 画面と記法（パーサ）とサーバーで同じ形を使うため、組み立てはここに置く。
 */
export function diaryMonthPath(month: string): string {
  return `/diary/month/${month}`
}

/** 振り返りのタスクに付けるタグ。前回の振り返りを探すのにも使う。 */
export const RETROSPECTIVE_TAG = '振り返り'

/** 振り返りの見出し。家族のアイコンは含めない（`retrospectiveNote`）。 */
const RETROSPECTIVE_HEADINGS: readonly string[] = [
  '仕事',
  'インプット',
  '囲碁',
  '個人開発',
  '健康',
  '生活改善',
  '外出',
  '[[変えたいこと・所感]]',
]

/** アイコンだけの行（`:name:`）。字下げした行は見出しではないので拾わない。 */
const ICON_HEADING = /^:[a-z0-9_-]+:\s*$/

/** 前回の振り返りを探すのに要るぶんだけ。 */
interface RetrospectiveSource {
  note: string | null
  tags: string[]
  createdAt: string
}

/**
 * 直近の振り返りから、見出しになっているアイコンを書いた順に取り出す。
 *
 * アイコンの見出しがまだ無い振り返り（作っただけのものなど）は飛ばす。
 */
function latestIconHeadings(items: readonly RetrospectiveSource[]): string[] {
  const newestFirst = items
    .filter((item) => item.tags.includes(RETROSPECTIVE_TAG))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  for (const { note } of newestFirst) {
    const headings = (note ?? '')
      .split('\n')
      .filter((line) => ICON_HEADING.test(line))
      .map((line) => line.trim())
    if (headings.length > 0) return [...new Set(headings)]
  }
  return []
}

/**
 * 月の振り返りのメモの雛形。見出しを並べ、最後にその月へのリンクを置く。
 *
 * 先頭に並べる家族のアイコンは、名前をコードに書かず、前回の振り返りから
 * 引き継ぐ（`useMyIcon` と同じく、誰のことかはデータの側に持つ）。
 *
 * リンクは本文のどこにあっても月のページから引けるので、最後に置いて
 * 読みものの頭を見出しから始める。
 */
export function retrospectiveNote(
  month: string,
  items: readonly RetrospectiveSource[],
): string {
  const icons = latestIconHeadings(items).join('\n')
  return [icons, ...RETROSPECTIVE_HEADINGS, `[${diaryMonthPath(month)}]`]
    .filter((block) => block !== '')
    .join('\n\n')
}
