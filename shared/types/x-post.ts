/** X のポスト1件（`GET /api/x-posts`）。 */
export interface XPostDto {
  url: string
  /** 投稿した日（YYYY-MM-DD、日本時間）。作業記録の日付にそのまま使える。 */
  date: string
  /** 投稿した時刻（ISO 8601、UTC）。 */
  createdAt: string
  text: string
}
