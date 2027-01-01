/**
 * note の記事の URL（docs/11-scrapbox-notation.md 11.7「note の記事」）。
 *
 * 画面（貼ったものが記事か）とサーバー（どの記事の画像を取るか）で同じ判定を使う。
 */
const NOTE_ARTICLE_PATTERN =
  /^https:\/\/note\.com\/[A-Za-z0-9_-]+\/n\/n[0-9a-z]+\/?(?:[?#][^\s[\]]*)?$/

export function isNoteArticleUrl(value: string): boolean {
  return NOTE_ARTICLE_PATTERN.test(value)
}
