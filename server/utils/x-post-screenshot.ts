import type { Browser, HTTPResponse, Page } from 'puppeteer-core'

/**
 * X のポストのスクショを撮る（docs/11-scrapbox-notation.md 11.7「X のポスト」）。
 *
 * 撮るのは x.com のページではなく、公式の埋め込みの中身
 * （`platform.twitter.com/embed/Tweet.html`）。x.com はログインしていない
 * ブラウザに案内を被せるが、埋め込みはログインなしでポストだけが出る。
 */
const EMBED_URL = 'https://platform.twitter.com/embed/Tweet.html'

/** 埋め込みの幅の上限（550px）に合わせる。 */
const VIEWPORT = { width: 550, height: 1200, deviceScaleFactor: 2 }

/** ポストが出るまで待つ上限。 */
const POST_TIMEOUT_MS = 15_000
/** 中の画像と書体を待つ上限。動画は読み込みが終わらないので、過ぎたら撮る。 */
const MEDIA_TIMEOUT_MS = 6_000

/**
 * 日本語の書体。Vercel の実行環境には入っていないので、これが無いと
 * 本文がすべて豆腐（□）になる。
 */
const FONT_CSS_URL =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&family=Noto+Sans+KR:wght@400;700&family=Noto+Sans+SC:wght@400;700&display=block'
const FONT_FAMILY = "'Noto Sans JP', 'Noto Sans KR', 'Noto Sans SC', sans-serif"

/** ポストそのものが見られない（削除・非公開・年齢制限など）。撮り直しても変わらない。 */
export class XPostUnavailableError extends Error {}

/**
 * 同梱の Chromium の既定から外す起動の指定。
 *
 * `--disable-web-security` があると、別のホストへの通信に `Origin` が付かない。
 * X はポストの中身（`tweet-result`）を `Origin` で確かめるので、403 になり
 * ポストが出てこない。ふつうのブラウザと同じ守りのまま開く。
 */
const DROPPED_ARGS = ['--disable-web-security', '--allow-running-insecure-content']

/**
 * ブラウザを起こす。
 *
 * Vercel では関数に同梱した Chromium、手元では入っている Chrome を使う
 * （同梱のものは Linux でしか動かない）。Chrome の場所が既定と違うときは
 * `CHROME_PATH` で指す。
 */
async function launchBrowser(): Promise<Browser> {
  const { default: puppeteer } = await import('puppeteer-core')

  if (process.env.VERCEL) {
    const { default: chromium } = await import('@sparticuz/chromium')
    chromium.setGraphicsMode = false
    const args = chromium.args.filter((arg) => !DROPPED_ARGS.includes(arg))
    return await puppeteer.launch({
      args: await puppeteer.defaultArgs({ args, headless: 'shell' }),
      executablePath: await chromium.executablePath(),
      headless: 'shell',
    })
  }

  const executablePath = process.env.CHROME_PATH
  return await puppeteer.launch(executablePath ? { executablePath } : { channel: 'chrome' })
}

export async function screenshotXPost(id: string): Promise<Uint8Array> {
  const browser = await launchBrowser()
  try {
    return await captureXPost(await browser.newPage(), id)
  } finally {
    await browser.close()
  }
}

/** ブラウザの起こし方から切り離した、撮る手順そのもの。 */
export async function captureXPost(page: Page, id: string): Promise<Uint8Array> {
  await page.setViewport(VIEWPORT)
  // 書体を差し込めるようにする
  await page.setBypassCSP(true)

  const unavailable = watchUnavailable(page)
  const refused = watchRefused(page)
  const query = new URLSearchParams({
    id,
    lang: 'ja',
    theme: 'light',
    dnt: 'true',
    hideThread: 'true',
  })
  await page.goto(`${EMBED_URL}?${query}`, {
    waitUntil: 'domcontentloaded',
    timeout: POST_TIMEOUT_MS,
  })

  const article = await Promise.race([
    page
      .waitForSelector('article', { visible: true, timeout: POST_TIMEOUT_MS })
      .catch((cause) => {
        // 待っても出なかった理由を、ログから追えるようにする
        const reasons = refused.join(', ') || '通信の失敗なし'
        throw new Error(`ポストが表示されませんでした（${reasons}）`, { cause })
      }),
    unavailable,
  ])
  if (!article) throw new Error('ポストが表示されませんでした')

  // 書体が取れなければここで失敗する（豆腐のまま残すより、URL のままのほうがよい）
  await page.addStyleTag({ url: FONT_CSS_URL })
  await page.addStyleTag({
    content: `* { font-family: ${FONT_FAMILY} !important; }`,
  })
  await page
    .waitForNetworkIdle({ idleTime: 500, timeout: MEDIA_TIMEOUT_MS })
    .catch(() => {})

  return await article.screenshot({ type: 'png' })
}

/** ポストの中身の応答を見張り、見られないと分かった時点で失敗する。 */
function watchUnavailable(page: Page): Promise<never> {
  const promise = new Promise<never>((_, reject) => {
    page.on('response', async (response: HTTPResponse) => {
      if (!new URL(response.url()).pathname.endsWith('/tweet-result')) return
      const missing =
        response.status() === 404 ||
        (await response.json().catch(() => null))?.__typename === 'TweetTombstone'
      if (missing) reject(new XPostUnavailableError('ポストを表示できません'))
    })
  })
  // race が終わった後に落ちても、拾われない失敗にしない
  promise.catch(() => {})
  return promise
}

/** 埋め込みの中で断られた・届かなかった通信を控える。 */
function watchRefused(page: Page): string[] {
  const refused: string[] = []
  const nameOf = (url: string) => {
    const { host, pathname } = new URL(url)
    return host + pathname
  }
  page.on('response', (response) => {
    if (response.status() >= 400) refused.push(`${response.status()} ${nameOf(response.url())}`)
  })
  page.on('requestfailed', (request) => {
    refused.push(`${request.failure()?.errorText} ${nameOf(request.url())}`)
  })
  return refused
}
