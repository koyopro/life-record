import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { ITEM_STATUSES, type ItemDetailDto, type ItemDto } from '../../shared/types/item'
import type { DiaryDetailDto, DiaryDto, DiarySummaryDto } from '../../shared/types/diary'
import type { Fetched } from '../../shared/types/fetched'
import type { LinkImageDto } from '../../shared/types/image'
import type { SearchHit } from '../../shared/types/search'
import { PICKER_TAG_COLORS, TAG_COLORS, normalizeTagName, type TagDto } from '../../shared/types/tag'
import { APP_TIME_ZONE, toAppDate } from '../../shared/utils/date'
import type { XPostDto } from '../../shared/types/x-post'
import { embedLinkImages, linkImageUrlsIn } from '../../shared/utils/link-image-url'
import { orderByNames, sortByColorGroup } from '../../shared/utils/tag-order'

/**
 * Claude から読み書きするための MCP サーバー（docs/18-mcp.md）。
 *
 * 中身は既存の API（`/api/...`）を呼ぶだけにする。検証・冪等性・
 * 完了時の繰り返し生成などは API 側にあり、ここで二重に持つと
 * 画面から操作したときと結果がずれるため。
 */

/** API を呼ぶ関数。本番では Nitro の `$fetch`（HTTP を介さない内部呼び出し）を渡す。 */
export type ApiCall = <T>(
  path: string,
  options?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; query?: Record<string, unknown>; body?: unknown },
) => Promise<T>

const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe('日付（YYYY-MM-DD、日本時間）')

/** 一覧で返す件数の既定値。全件を返すと会話の文脈を食いつぶすため。 */
const DEFAULT_LIST_LIMIT = 50

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

/** API のエラーを、Claude が読んで直せる形で返す。 */
function failure(error: unknown): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: messageOf(error) }] }
}

function messageOf(error: unknown): string {
  const e = error as { data?: { message?: string }; message?: string; statusCode?: number }
  const message = e?.data?.message ?? e?.message ?? String(error)
  const status = e?.statusCode ? ` (HTTP ${e.statusCode})` : ''
  return `${message}${status}`
}

async function run(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return json(await fn())
  } catch (error) {
    return failure(error)
  }
}

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * 期限を日本時間で読める形にする（`YYYY-MM-DD` / `YYYY-MM-DD HH:mm`）。
 *
 * API の dueAt は UTC の ISO 8601 で、日付だけの期限（23:59 JST）は
 * UTC では14:59になる。そのまま渡すと日付を読み違えやすい。
 */
export function formatDue(dueAt: string | null, hasTime: boolean): string | null {
  if (!dueAt) return null
  const at = new Date(dueAt)
  return hasTime ? `${toAppDate(at)} ${timeFormatter.format(at)}` : toAppDate(at)
}

/** 一覧向けに Item を縮める。本文は先頭だけにする。 */
function brief(item: ItemDto) {
  return {
    id: item.id,
    title: item.title,
    status: item.status,
    priority: item.priority,
    due: formatDue(item.dueAt, item.dueHasTime),
    tags: item.tags,
    url: item.url,
    recurring: item.recurrenceRule !== null,
    excerpt: item.body ? item.body.slice(0, 200) : null,
  }
}

/**
 * 期限の入力（日本時間）を API が受け取る ISO 8601 にする。
 *
 * 日付だけなら、画面から付けた期限と同じく当日の 23:59 にする
 * （docs/02-data-model.md の due_has_time）。
 */
export function toDuePatch(due: string | null): { dueAt: string | null; dueHasTime: boolean } {
  if (due === null) return { dueAt: null, dueHasTime: false }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?$/.exec(due)
  if (!m) throw new Error('期限は YYYY-MM-DD または YYYY-MM-DDTHH:mm で指定してください')
  return m[2]
    ? { dueAt: `${m[1]}T${m[2]}:00+09:00`, dueHasTime: true }
    : { dueAt: `${m[1]}T23:59:00+09:00`, dueHasTime: false }
}

/** 既存の本文の後ろに書き足す。間は1行空けず、改行1つでつなぐ。 */
export function appendText(current: string, addition: string): string {
  if (!current.trim()) return addition
  return `${current.replace(/\s+$/, '')}\n${addition}`
}

/** 画像にできず、URL のまま残したもの。 */
interface LinkImageFailure {
  url: string
  error: string
}

/**
 * 書き足す本文のうち、X のポスト・note の記事の URL だけの行を画像に置き換える。
 * 画面で貼ったときと同じ結果にする（docs/11-scrapbox-notation.md 11.7）。
 *
 * 画像にできなくても書き込みは止めず、URL のまま残して理由を返す。
 */
async function withLinkImages(
  api: ApiCall,
  text: string,
): Promise<{ text: string; failures: LinkImageFailure[] }> {
  const paths = new Map<string, string>()
  const failures: LinkImageFailure[] = []
  // 1枚ごとにブラウザを起こすので、メモリを使いすぎないよう順に作る
  for (const url of linkImageUrlsIn(text)) {
    try {
      const { path } = await api<LinkImageDto>('/api/link-images', { method: 'POST', body: { url } })
      paths.set(url, path)
    } catch (error) {
      failures.push({ url, error: messageOf(error) })
    }
  }
  return { text: embedLinkImages(text, paths), failures }
}

/** 画像にできなかった URL があれば、結果に添える。 */
function withFailures<T extends object>(result: T, failures: LinkImageFailure[]) {
  return failures.length ? { ...result, linkImageFailures: failures } : result
}

const LINK_IMAGE_NOTE =
  'X のポスト・note の記事の URL だけの行は、自動でリンクつきの画像になる（1件に数秒〜十数秒かかる。できなければ URL のまま残り、linkImageFailures で返る）。'

export function createMcpServer(api: ApiCall, now: Date = new Date()): McpServer {
  const today = toAppDate(now)

  const server = new McpServer(
    { name: 'life-record', version: '1.0.0' },
    {
      instructions: [
        '個人用の記録サービス（タスク・作業記録・日記）です。',
        `今日の日付は ${today}（日本時間）です。日付はすべて日本時間の YYYY-MM-DD で扱います。`,
        '- Item: タスク。status は backlog（未着手）/ in_progress（作業中）/ closed（完了）。',
        '- 作業記録（Section）: Item に対する、ある日の作業メモ。1つの Item につき1日1件にまとめる。',
        '- 日記（Diary）: 1日1ページ。',
        '本文は Scrapbox 記法のプレーンテキスト（行頭のスペースで箇条書き、[リンク]、`code` など）。',
        '日記や作業記録を書き換えるときは、利用者が書いた内容を消さないよう、原則 append を使ってください。',
      ].join('\n'),
    },
  )

  server.registerTool(
    'search',
    {
      title: '横断検索',
      description: 'タスクのタイトル・作業記録・日記の本文を部分一致で検索する。新しい順に最大100件。',
      inputSchema: {
        q: z.string().min(1).describe('検索語'),
        kind: z.enum(['all', 'item', 'section', 'diary']).optional().describe('対象の種別。既定は all'),
        status: z.enum(ITEM_STATUSES).optional(),
        tag: z.string().optional().describe('タグ名で絞る（日記は対象外になる）'),
        from: DATE.optional(),
        to: DATE.optional(),
      },
      annotations: { readOnlyHint: true },
    },
    (args) => run(() => api<SearchHit[]>('/api/search', { query: args })),
  )

  server.registerTool(
    'list_items',
    {
      title: 'タスク一覧',
      description:
        'タスクの一覧を、重要度順→期限順で返す。本文は先頭200文字だけ。詳細は get_item で取る。',
      inputSchema: {
        status: z.enum([...ITEM_STATUSES, 'all']).optional().describe('既定は all'),
        open: z.boolean().optional().describe('true なら未完了だけ'),
        dueToday: z.boolean().optional().describe('true なら期限が今日まで（期限切れを含む）のものだけ'),
        tag: z.string().optional(),
        untagged: z.boolean().optional().describe('true ならタグの無いものだけ'),
        limit: z.number().int().min(1).max(500).optional().describe(`既定は ${DEFAULT_LIST_LIMIT}`),
      },
      annotations: { readOnlyHint: true },
    },
    ({ status, open, dueToday, tag, untagged, limit }) =>
      run(async () => {
        const { data: items } = await api<Fetched<ItemDto[]>>('/api/items', {
          query: {
            status,
            open: open ? 'true' : undefined,
            dueUntil: dueToday ? 'today' : undefined,
            tag,
            untagged: untagged ? 'true' : undefined,
          },
        })
        const max = limit ?? DEFAULT_LIST_LIMIT
        return { total: items.length, items: items.slice(0, max).map(brief) }
      }),
  )

  server.registerTool(
    'get_item',
    {
      title: 'タスクの詳細',
      description: 'タスク1件の詳細と、すべての作業記録（日付の古い順）を返す。',
      inputSchema: { id: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      run(async () => {
        const { data } = await api<Fetched<ItemDetailDto>>(`/api/items/${id}`)
        const { dueAt, dueHasTime, ...item } = data
        return { ...item, due: formatDue(dueAt, dueHasTime) }
      }),
  )

  server.registerTool(
    'create_item',
    {
      title: 'タスクを追加',
      description: [
        'タスクを追加する。1行目がタイトルで、SmartAdd の記法が使える:',
        '`#タグ`、`!1`〜`!3`（重要度、1が高）、`^明日` `^2026-12-01` `^金曜 15:00`（期限）、',
        '`^なし`（期限なし）、`*毎週`（繰り返し）、URL。期限を書かなければ今日になる。',
        '2行目以降は、その日の作業記録（本文）になる。',
      ].join(''),
      inputSchema: {
        text: z.string().min(1),
        status: z.enum(ITEM_STATUSES).optional().describe('既定は backlog'),
      },
    },
    ({ text, status }) =>
      run(async () => brief(await api<ItemDto>('/api/items', { method: 'POST', body: { text, status } }))),
  )

  server.registerTool(
    'update_item',
    {
      title: 'タスクを更新',
      description:
        '指定した項目だけを変更する。closed にすると完了扱いになり、繰り返しタスクなら次の回が作られる。',
      inputSchema: {
        id: z.string().uuid(),
        title: z.string().min(1).optional(),
        status: z.enum(ITEM_STATUSES).optional(),
        priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.null()]).optional().describe('1(高)〜3(低)。null で外す'),
        url: z.string().nullable().optional().describe('null で外す'),
        due: z
          .string()
          .nullable()
          .optional()
          .describe('期限。YYYY-MM-DD（日付のみ）または YYYY-MM-DDTHH:mm（日本時間）。null で外す'),
      },
      annotations: { idempotentHint: true },
    },
    ({ id, due, ...rest }) =>
      run(async () => {
        const body: Record<string, unknown> = Object.fromEntries(
          Object.entries(rest).filter(([, v]) => v !== undefined),
        )
        if (due !== undefined) Object.assign(body, toDuePatch(due))
        return brief(await api<ItemDto>(`/api/items/${id}`, { method: 'PATCH', body }))
      }),
  )

  server.registerTool(
    'set_item_tags',
    {
      title: 'タグの付け外し',
      description: 'タスクにタグを付ける / 外す。無いタグは作られる。',
      inputSchema: {
        ids: z.array(z.string().uuid()).min(1),
        add: z.array(z.string()).optional(),
        remove: z.array(z.string()).optional(),
      },
      annotations: { idempotentHint: true },
    },
    ({ ids, add, remove }) =>
      run(() => api('/api/items/tags', { method: 'POST', body: { ids, add, remove } })),
  )

  server.registerTool(
    'list_tags',
    {
      title: 'タグ一覧',
      description: 'タグの一覧（未完了のタスクの件数つき）。画面と同じ並び順で返す。',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => run(() => api('/api/tags')),
  )

  server.registerTool(
    'reorder_tags',
    {
      title: 'タグを並べ替える',
      description: [
        'タグ一覧の並び順を変える。names に並べたい順でタグ名を渡すと、その順で先頭に置き、',
        '渡さなかったタグは今の順のまま後ろに続く。byColor=true なら色ごとにまとめる',
        '（色相順、同じ色相は濃い色→淡い色、色なしは最後。同じ色どうしは今の順を保つ）。',
        '両方を指定すると、names で並べた後に色ごとにまとめる。',
      ].join(''),
      inputSchema: {
        names: z.array(z.string()).optional(),
        byColor: z.boolean().optional(),
      },
      annotations: { idempotentHint: true },
    },
    ({ names, byColor }) =>
      run(async () => {
        if (!names?.length && !byColor) throw new Error('names か byColor を指定してください')
        const current = await api<TagDto[]>('/api/tags')
        let next = current
        if (names?.length) {
          const unknown = names.filter((name) => !current.some((t) => t.name === (normalizeTagName(name) ?? name)))
          if (unknown.length) throw new Error(`タグが見つかりません: ${unknown.join(', ')}`)
          next = orderByNames(next, names.map((name) => normalizeTagName(name) ?? name))
        }
        if (byColor) next = sortByColorGroup(next)
        const saved = await api<TagDto[]>('/api/tags/reorder', {
          method: 'POST',
          body: { ids: next.map((tag) => tag.id) },
        })
        return saved.map((tag) => ({ name: tag.name, color: tag.color }))
      }),
  )

  server.registerTool(
    'set_tag_colors',
    {
      title: 'タグの色を変える',
      description: [
        'タグの色をまとめて変える。タグは名前で指定し、無い名前は作らずにエラーとして返す。',
        `使う色: ${PICKER_TAG_COLORS.join(', ')}。`,
        '（色相の順。blue は水色、purple は藤紫、yellow ははっきりした黄色）。これ以外の色は似ていて見分けが付かないので使わない（受け付けはする）。',
        'null で色を外す（未設定に戻す）。',
      ].join(''),
      inputSchema: {
        changes: z
          .array(
            z.object({
              name: z.string().min(1).describe('タグ名'),
              color: z.enum(TAG_COLORS).nullable(),
            }),
          )
          .min(1),
      },
      annotations: { idempotentHint: true },
    },
    ({ changes }) =>
      run(async () => {
        const tags = await api<TagDto[]>('/api/tags')
        const byName = new Map(tags.map((t) => [t.name, t]))
        // 1件の失敗で残りを止めない。どれが変わったかを1件ずつ返す
        const results = []
        for (const { name, color } of changes) {
          const tag = byName.get(normalizeTagName(name) ?? name)
          if (!tag) {
            results.push({ name, ok: false, error: 'タグが見つかりません' })
            continue
          }
          try {
            const updated = await api<TagDto>(`/api/tags/${tag.id}`, { method: 'PATCH', body: { color } })
            results.push({ name: updated.name, ok: true, before: tag.color, color: updated.color })
          } catch (error) {
            const e = error as { data?: { message?: string }; message?: string }
            results.push({ name, ok: false, error: e?.data?.message ?? e?.message ?? String(error) })
          }
        }
        return results
      }),
  )

  server.registerTool(
    'add_work_log',
    {
      title: '作業記録を書き足す',
      description:
        'タスクのその日の作業記録に書き足す。その日の記録がすでにあれば末尾に追記し、無ければ作る（1日1件にまとめる）。' +
        LINK_IMAGE_NOTE,
      inputSchema: {
        itemId: z.string().uuid(),
        body: z.string().min(1).describe('書き足す本文（Scrapbox 記法）'),
        date: DATE.optional().describe('既定は今日'),
      },
    },
    ({ itemId, body, date }) =>
      run(async () => {
        const day = date ?? today
        // 画像を作るのに時間がかかるので、今の本文を読む前に済ませる（間の編集を消さない）
        const { text, failures } = await withLinkImages(api, body)
        const { data: item } = await api<Fetched<ItemDetailDto>>(`/api/items/${itemId}`)
        // 同じ日に複数あるときは最後の1件が当日の枠（docs/03-functional-spec.md 3.2）
        const existing = item.sections.filter((s) => s.date === day).at(-1)
        if (existing) {
          const updated = await api<object>(`/api/sections/${existing.id}`, {
            method: 'PATCH',
            body: { body: appendText(existing.body, text) },
          })
          return withFailures(updated, failures)
        }
        const created = await api<object>('/api/sections', {
          method: 'POST',
          body: { itemId, date: day, body: text },
        })
        return withFailures(created, failures)
      }),
  )

  server.registerTool(
    'update_work_log',
    {
      title: '作業記録を書き換える',
      description:
        '作業記録1件の本文または日付を置き換える。本文は丸ごと置き換わるので、先に get_item で今の本文を読むこと。',
      inputSchema: {
        id: z.string().uuid().describe('作業記録（Section）の id'),
        body: z.string().optional(),
        date: DATE.optional(),
      },
      annotations: { destructiveHint: true, idempotentHint: true },
    },
    ({ id, body, date }) => run(() => api(`/api/sections/${id}`, { method: 'PATCH', body: { body, date } })),
  )

  server.registerTool(
    'get_diary',
    {
      title: '日記を読む',
      description: 'その日の日記と、その日に作業したタスク・作業記録を返す。',
      inputSchema: { date: DATE.optional().describe('既定は今日') },
      annotations: { readOnlyHint: true },
    },
    ({ date }) =>
      run(async () => {
        const { data } = await api<Fetched<DiaryDetailDto>>(`/api/diaries/${date ?? today}`)
        return data
      }),
  )

  server.registerTool(
    'list_diaries',
    {
      title: '日記の一覧',
      description: '日記の一覧（日付の新しい順、本文は抜粋）。',
      inputSchema: {
        from: DATE.optional(),
        to: DATE.optional(),
        limit: z.number().int().min(1).max(200).optional().describe('既定は30（期間指定時は200）'),
      },
      annotations: { readOnlyHint: true },
    },
    (args) => run(() => api<DiarySummaryDto[]>('/api/diaries', { query: args })),
  )

  server.registerTool(
    'write_diary',
    {
      title: '日記を書く',
      description:
        'その日の日記に書く。mode=append（既定）は末尾に書き足す。mode=replace は全体を置き換える（空にすると日記が消える）。' +
        `append では、${LINK_IMAGE_NOTE}`,
      inputSchema: {
        body: z.string(),
        date: DATE.optional().describe('既定は今日'),
        mode: z.enum(['append', 'replace']).optional(),
      },
      annotations: { destructiveHint: true },
    },
    ({ body, date, mode }) =>
      run(async () => {
        const day = date ?? today
        let next = body
        let failures: LinkImageFailure[] = []
        if ((mode ?? 'append') === 'append') {
          const added = await withLinkImages(api, body)
          failures = added.failures
          const { data: current } = await api<Fetched<DiaryDetailDto>>(`/api/diaries/${day}`)
          next = appendText(current.body, added.text)
        }
        const saved = await api<DiaryDto>(`/api/diaries/${day}`, { method: 'PUT', body: { body: next } })
        return withFailures(saved, failures)
      }),
  )

  server.registerTool(
    'list_x_posts',
    {
      title: '自分の X のポスト',
      description:
        '利用者自身の X のポストを、期間（両端を含む、日本時間）で古い順に返す。返信とリポストは含まない。' +
        '読んだ件数に応じて課金されるので、要る期間だけを指定する。',
      inputSchema: { from: DATE, to: DATE.optional().describe('既定は from と同じ日') },
      annotations: { readOnlyHint: true },
    },
    ({ from, to }) => run(() => api<XPostDto[]>('/api/x-posts', { query: { from, to: to ?? from } })),
  )

  return server
}
