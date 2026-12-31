import { isNoteArticleUrl } from '../note-article'
import { parseScrapbox } from './parse'
import type { IframeNode, Inline, Line, PageLinkNode } from './types'

/**
 * AST から HTML を作る（docs/11-scrapbox-notation.md）。
 *
 * 入力はユーザーが書いたテキストなので、**必ず全てエスケープしてから**
 * 組み立てる。属性値に入る URL も、危険なスキームを弾く。
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char]!)
}

/**
 * 属性に入れてよい URL だけを通す。
 *
 * `javascript:` などのスキームを弾く。相対パスは自前の画像なので許可する。
 */
function safeUrl(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.startsWith('/')) return trimmed
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return null
}

/**
 * 描画のときだけ要る情報。
 *
 * `:name:`（自分で登録したアイコン）は、記法を読む時点では画像かどうかを
 * 決められない。登録の一覧はサーバーにあるので、描画する側から渡す
 * （docs/11-scrapbox-notation.md 11.8）。
 */
export interface RenderOptions {
  /** アイコンの名前 → 画像のパス。渡さなければ、書かれたままの文字を出す。 */
  icons?: Record<string, string>
}

/** 全行をまとめて描画する（読み取り専用の表示向け）。 */
export function renderScrapbox(input: string, options: RenderOptions = {}): string {
  return parseScrapbox(input)
    .map(
      (line) =>
        `<div class="${lineClass(line)}"${indentStyle(line)}>${renderLine(line, options)}</div>`,
    )
    .join('')
}

/**
 * 1行分の中身を HTML にする。
 *
 * 行の外側（`div` と字下げ）は呼び出し側が組み立てる。カーソルのある行だけを
 * テキスト入力に差し替えるとき、外枠を共通にしておくと見た目がずれない。
 */
export function renderLine(line: Line, options: RenderOptions = {}): string {
  switch (line.type) {
    case 'codeHeader':
      // `code:` は行頭として余白に置き換えるので、ここではファイル名だけを出す
      return `<span class="sb-code__name">${escapeHtml(line.content) || '&nbsp;'}</span>`
    case 'codeBody':
      return `<code class="sb-code__text">${escapeHtml(line.content) || '&nbsp;'}</code>`
    case 'rule':
      // ハイフンは線そのものになるので、文字としては出さない
      return '<hr class="sb-rule" />'
    case 'tableHeader':
      // `table:` は行頭として余白に置き換えるので、ここでは名前だけを出す
      return `<span class="sb-table__name">${escapeHtml(line.content) || '&nbsp;'}</span>`
    case 'tableRow':
      return line.cells
        .map(
          (cell) =>
            `<span class="sb-table__cell">${renderInline(cell, options) || '&nbsp;'}</span>`,
        )
        .join('')
    case 'quote':
    case 'text': {
      const html = renderInline(line.nodes, options)
      // 空行の高さを保つ
      return html || '&nbsp;'
    }
  }
}

/** 行の外枠に付けるクラス。 */
export function lineClass(line: Line): string {
  const classes = ['sb-line', `sb-line--${kebab(line.type)}`]
  if (line.indent > 0) classes.push('sb-line--indented')
  if (line.type === 'codeBody' && line.last) classes.push('sb-line--code-last')
  if (line.type === 'tableRow' && line.last) classes.push('sb-line--table-last')
  return classes.join(' ')
}

/** 字下げと桁の幅は CSS 変数で渡す。どちらも数値から作るので属性に入れても安全。 */
export function indentStyle(line: Line): string {
  const declarations = [
    line.indent > 0 ? `--sb-indent:${line.indent}` : '',
    tableColumns(line) ? `--sb-table-cols:${tableColumns(line)}` : '',
  ].filter(Boolean)

  return declarations.length ? ` style="${declarations.join(';')}"` : ''
}

/**
 * 表の行の桁割り（`grid-template-columns` の値）。表の行でなければ null。
 *
 * 幅は文字数の目安（全角=2・半角=1）から作る。表示は等幅ではないので
 * ぴったりにはならないが、**表の中の全行が同じ値を使う**ので桁はそろう。
 * `parse.ts` の columnWidths を参照。
 */
export function tableColumns(line: Line): string | null {
  if (line.type !== 'tableRow') return null
  /*
   * 幅の単位は `ch`（数字1文字の幅）。半角1文字ぶんの幅そのものなので、
   * 数えた文字数（半角=1・全角=2）をそのまま掛ければ、**中身が折り返さずに
   * 収まる**幅になる。`em` で見積もると数字や英字のほうが広く、`2025/08/03`
   * のような桁が入りきらずに折り返してしまう。
   *
   * 上限だけを決めた桁（`minmax(0, …)`）にする。決め打ちの幅だけだと、
   * 狭い画面で表が入りきらないときにセルが枠からはみ出す。上限にしておけば、
   * 収まらないぶんは詰められて枠の中に留まる。詰め方は幅と画面の広さだけで
   * 決まるので、詰まっても行どうしの桁はそろう。
   */
  return line.columns
    .map((width) => `minmax(0, calc(${width} * 1ch + 1.25rem))`)
    .join(' ')
}

function kebab(value: string): string {
  return value.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
}

export function renderInline(nodes: Inline[], options: RenderOptions = {}): string {
  return nodes.map((node) => renderNode(node, options)).join('')
}

function renderNode(node: Inline, options: RenderOptions): string {
  switch (node.type) {
    case 'text':
      return escapeHtml(node.value)

    case 'code':
      return `<code class="sb-code-inline">${escapeHtml(node.value)}</code>`

    case 'decoration': {
      const inner = renderInline(node.nodes, options)
      const classes = ['sb-deco']
      // Scrapbox は `*` の数で文字サイズが変わる。見出し記法はない。
      if (node.level > 0) classes.push(`sb-deco--level${Math.min(node.level, 6)}`)
      if (node.italic) classes.push('sb-deco--italic')
      if (node.strike) classes.push('sb-deco--strike')
      if (node.underline) classes.push('sb-deco--underline')
      if (node.highlight) classes.push('sb-deco--highlight')
      if (node.alert) classes.push('sb-deco--alert')
      if (node.muted) classes.push('sb-deco--muted')
      if (node.warning) classes.push('sb-deco--warning')
      return `<span class="${classes.join(' ')}">${inner}</span>`
    }

    case 'link': {
      const href = safeUrl(node.href)
      const inner = renderInline(node.nodes, options)
      if (!href) return inner
      // アプリ内のパス（/items/... /diary/...）は、同じタブの中の
      // ページ遷移として扱う。外部リンクと違い、新規タブを開くと
      // 一覧やタブが増えるだけで、日記とタスクを行き来する用途に合わない。
      if (href.startsWith('/')) {
        return `<a class="sb-link sb-link--internal" href="${escapeHtml(href)}">${inner}</a>`
      }
      return `<a class="sb-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
    }

    case 'pageLink':
      return renderPageLink(node)

    case 'image': {
      const src = safeUrl(node.src)
      if (!src) return escapeHtml(node.src)
      // note の記事へのリンクは、読む画像ではなく入口なので小さく出す（11.7「note の記事」）
      const card = node.href !== undefined && isNoteArticleUrl(node.href)
      const classes = node.large
        ? 'sb-image sb-image--large'
        : card
          ? 'sb-image sb-image--card'
          : 'sb-image'
      const img = `<img class="${classes}" src="${escapeHtml(src)}" alt="" loading="lazy" />`
      const href = node.href ? safeUrl(node.href) : null
      if (!href) return img
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${img}</a>`
    }

    case 'hashtag':
      return `<span class="sb-hashtag">#${escapeHtml(node.name)}</span>`

    case 'iframe':
      return renderIframe(node)

    case 'icon': {
      const src = options.icons?.[node.name]
      // 登録が無ければ書かれたままの文字を出す。`12:30:45` のような
      // 普通の文章を、記法として食べてしまわないため
      if (!src) return escapeHtml(node.raw)

      const safe = safeUrl(src)
      if (!safe) return escapeHtml(node.raw)
      return `<img class="sb-icon" src="${escapeHtml(safe)}" alt="${escapeHtml(node.raw)}" title="${escapeHtml(node.raw)}" loading="lazy" />`
    }
  }
}

/**
 * `[題]` を、**リンク先の決まっていない TODO へのリンク**として出す
 * （docs/11-scrapbox-notation.md 11.13）。
 *
 * 押したときに手元の TODO から探すので、ここでは一覧を見ない（見ようとすると、
 * 本文に書かれたリンクの数だけ検索が要る）。書かれたままの文字列（`raw`）を
 * 添えておき、リンク先が決まったところで本文のその部分を書き換える。
 *
 * `button` にするのは、キーボードでも同じように開けるようにするため
 * （`span` + `role` では Enter で押せない）。行き先が決まっていないので
 * `a` にはしない。
 *
 * 題が `/` で始まるもの（`[/items/壊れたid]` など）はアプリ内のパスの
 * 書き損じで、TODO の題ではない。押せるようにはせず、印だけ付けて出す。
 */
function renderPageLink(node: PageLinkNode): string {
  const title = escapeHtml(node.title)
  if (node.title.startsWith('/')) return `<span class="sb-page-link">${title}</span>`

  return (
    `<button type="button" class="sb-page-link sb-page-link--todo"` +
    ` data-todo-text="${title}" data-todo-raw="${escapeHtml(node.raw)}"` +
    ` title="「${title}」の作業記録を書く">${title}</button>`
  )
}

/**
 * 埋め込み（`[URL]`）を出す（docs/11-scrapbox-notation.md 11.12）。
 *
 * URL は**属性としてだけ**渡す。ユーザーが書いた文字列なので、エスケープの
 * うえで `src` に入れ、HTML として解釈させる余地を作らない（11.10）。
 * パーサーは `http(s)` の、決めたホストのものしか埋め込みにしないが、
 * ここでも通す URL を確かめる（描画側だけを見て安全と分かるようにするため）。
 *
 * 横幅は本文の幅いっぱい（CSS）。高さは節点の値をそのまま px で入れる。
 * 数値としてしか作らないので属性に入れても安全。
 */
function renderIframe(node: IframeNode): string {
  const src = safeUrl(node.url)
  // 認めない URL は、書かれたままの文字として出す（リンクと同じ扱い）
  if (!src) return escapeHtml(node.url)

  const url = escapeHtml(src)
  const frame =
    `<iframe class="sb-iframe" src="${url}" style="height:${node.height}px"` +
    ` title="${url}" loading="lazy"` +
    /*
     * 外の頁を自分の頁の中で動かすので、こちら側に手を出せる権限は渡さない。
     *
     * - `allow-scripts` `allow-same-origin`: 中の頁がふつうに動くために要る
     *   （埋め込み先は別オリジンなので、`allow-same-origin` で渡すのは
     *   「その頁自身のオリジン」＝ もともと持っているものだけ）
     * - `allow-forms` `allow-popups`: 中のフォーム送信とリンクの新規タブ
     * - 渡さないもの: `allow-top-navigation`（こちらの画面を勝手に飛ばす）、
     *   `allow-modals`、`allow-popups-to-escape-sandbox`
     */
    ` sandbox="allow-scripts allow-same-origin allow-forms allow-popups"></iframe>`

  /*
   * そのページを開く小さなボタンを、**埋め込みの右下に重ねて**置く。
   *
   * 開く道を親（こちら）側に持つのは、埋め込みの中からはきれいに開けない
   * ため（docs/11-scrapbox-notation.md 11.12「そのページを開く」）。
   * sandbox には `allow-top-navigation` も `allow-popups-to-escape-sandbox` も
   * 渡していないので、中のページからはこちらの画面を動かせない。
   *
   * 重ねるのは、**埋め込みの高さを変えないため**（下に1行足すと、本文の中で
   * 埋め込みの背が揃わなくなる）。中の操作 UI を覆わないよう、隅に小さく置く。
   */
  const open =
    `<a class="sb-embed__open" href="${url}" target="_blank" rel="noopener noreferrer"` +
    ` title="${url} を開く" aria-label="${url} を別のタブで開く">` +
    `<span aria-hidden="true">↗</span></a>`

  return `<span class="sb-embed">${frame}${open}</span>`
}

/**
 * 記法を取り除いた読みやすい文字列にする。
 *
 * 一覧カードの抜粋など、装飾を出さずに中身だけ見せたい場所で使う。
 * `[* 見出し]` がそのまま見えていると読みにくいため。
 */
export function toPlainText(input: string): string {
  return parseScrapbox(input)
    .map((line) => {
      switch (line.type) {
        // コードブロックも、リストの中に埋め込まれていれば字下げを保つ
        case 'codeHeader':
        case 'codeBody':
          return `${' '.repeat(line.indent)}${line.content}`
        case 'quote':
        case 'text':
          return `${' '.repeat(line.indent)}${plainInline(line.nodes)}`
      }
    })
    .join('\n')
    .trim()
}

function plainInline(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.value
        case 'decoration':
          return plainInline(node.nodes)
        case 'link':
          return plainInline(node.nodes)
        case 'pageLink':
          return node.title
        case 'image':
          return ''
        case 'hashtag':
          return `#${node.name}`
        // 抜粋では画像を出さないので、書かれたままの `:name:` を残す
        case 'icon':
          return node.raw
        // 埋め込みは絵として出せないので、書かれた URL をそのまま残す
        case 'iframe':
          return node.url
      }
    })
    .join('')
}
