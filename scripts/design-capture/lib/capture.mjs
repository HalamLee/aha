// 캡처 공통 함수. ego-browser 안에서 돌고, page는 ego의 Page 객체예요.
import fs from 'node:fs/promises'
import { LINKS } from '../screens/links.mjs'

// 데모 시드 데이터의 최신 시각(2026-12-18 밤) 바로 뒤로 시간을 고정해요. 이유는 README 참고.
const FREEZE = `(() => { const F = Date.parse('2026-12-18T23:00:00+09:00'), R = Date.now(), D = Date;
  class FD extends D { constructor(...a) { if (a.length === 0) super(F + (D.now() - R)); else super(...a) } static now() { return F + (D.now() - R) } }
  window.Date = FD })()`

export const STORE_KEY = 'aha-prototype:v1' // app/src/store/DemoStore.tsx의 KEY

export const viewport = (page, width, height = 900) =>
  page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })

export async function setup(page) {
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: FREEZE })
}

/** 데모 저장소를 비워서 화면마다 같은 처음 상태에서 시작해요 */
export async function resetDemo(page, app) {
  await page.goto(app + '/')
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
}

/** 데모 상태 전환: guest | pending | noprofile | member | admin */
export async function persona(page, app, who) {
  const label = { guest: '비로그인', pending: '승인 대기', noprofile: '프로필 미등록', member: '수강생', admin: '관리자' }[who]
  if (!label) throw new Error('모르는 데모 상태: ' + who)
  await page.goto(app + '/')
  await page.waitForSelector('.demo-switch')
  await page.evaluate(() => { document.querySelector('.demo-pill')?.click() })
  await page.waitForSelector('.demo-seg')
  await page.evaluate((l) => { [...document.querySelectorAll('.demo-seg button')].find((b) => b.textContent.trim() === l)?.click() }, label)
  await page.waitForTimeout(300)
}

export async function go(page, app, path) {
  await page.goto(app + path)
  await page.waitForSelector('#main, .gate, .auth', { timeout: 15000 }).catch(() => {})
  await settle(page)
}

export async function settle(page) {
  await page.waitForFunction(() => document.fonts.ready.then(() => true) && !document.querySelector('.skeleton, [aria-busy="true"]'), undefined, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(400)
}

/** 저장된 데모 상태를 직접 고쳐요. change는 페이지 안에서 실행돼요(바깥 변수는 arg로 넘겨요). */
export const editStore = (page, change, arg) => page.evaluate(({ key, code, arg }) => {
  const s = JSON.parse(localStorage.getItem(key))
  new Function('s', 'arg', `(${code})(s, arg)`)(s, arg)
  localStorage.setItem(key, JSON.stringify(s))
}, { key: STORE_KEY, code: change.toString(), arg: arg ?? null })

/** 저장된 데모 로그인 사용자를 바꿔요(상태 초기화 없이) */
export const loginAs = (page, id) => editStore(page, (s, userId) => { s.userId = userId }, id)

export const clickText = (page, sel, text) => page.evaluate(({ sel, text }) => {
  const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().includes(text))
  if (!el) throw new Error('못 찾음: ' + sel + ' / ' + text)
  el.click(); return true
}, { sel, text })

export const click = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel)
  if (!el) throw new Error('못 찾음: ' + sel)
  el.click()
}, sel)

export const has = (page, sel) => page.evaluate((sel) => !!document.querySelector(sel), sel)

/** 확인 창·모달이 뜰 때까지 기다려요 */
export const waitDialog = async (page) => {
  await page.waitForSelector('[role=dialog], [role=alertdialog], .modal', { timeout: 4000 })
  await page.waitForTimeout(300)
}

/** 지금 화면을 정적 HTML로 직렬화해서 저장해요. 링크는 screens/links.mjs로 시안 파일끼리 이어요. */
export async function save(page, outDir, file, title) {
  const links = LINKS.map(([re, f]) => [re.source, f])
  const html = await page.evaluate(({ links, title }) => {
    const live = [...document.querySelectorAll('input, textarea, select')]
    const root = document.documentElement.cloneNode(true)
    const cl = [...root.querySelectorAll('input, textarea, select')]
    live.forEach((el, i) => {
      const c = cl[i]; if (!c) return
      if (el.tagName === 'TEXTAREA') c.textContent = el.value
      else if (el.tagName === 'SELECT') [...c.options].forEach((o, k) => { if (el.options[k]?.selected) o.setAttribute('selected', ''); else o.removeAttribute('selected') })
      else if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked) c.setAttribute('checked', ''); else c.removeAttribute('checked') }
      else if (el.type !== 'file' && el.type !== 'password') c.setAttribute('value', el.value)
    })
    const lc = [...document.querySelectorAll('canvas')], cc = [...root.querySelectorAll('canvas')]
    lc.forEach((c, i) => { try { cc[i].setAttribute('style', `${cc[i].getAttribute('style') ?? ''};background: url(${c.toDataURL('image/jpeg', 0.82)}) center / 100% 100% no-repeat`) } catch { /* 그릴 수 없으면 그대로 */ } })
    root.querySelectorAll('script, noscript, link, style, meta, title, .demo-switch, .proto-band, [data-vite-dev-id]').forEach((e) => e.remove())
    const rules = links.map(([s, f]) => [new RegExp(s), f])
    root.querySelectorAll('a[href]').forEach((a) => {
      const h = a.getAttribute('href')
      if (!h || h.startsWith('#') || /^(https?:|mailto:|tel:)/.test(h)) { if (/^https?:\/\/(localhost|127)/.test(h || '')) a.setAttribute('href', '#') ; return }
      const path = h.split(/[?#]/)[0]
      const hit = rules.find(([re]) => re.test(path))
      a.setAttribute('href', hit ? hit[1] + '.html' : '#')
    })
    root.querySelectorAll('[data-reactroot], [data-react-helmet]').forEach((e) => e.removeAttribute('data-reactroot'))
    const body = root.querySelector('body')
    const attrs = [...body.attributes].map((a) => ` ${a.name}="${a.value}"`).join('')
    return `<!DOCTYPE html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n<title>${title} · 아하 시안</title>\n<link rel="stylesheet" href="../tokens.css">\n<link rel="stylesheet" href="../components.css">\n</head>\n<body${attrs}>\n${body.innerHTML}\n</body>\n</html>\n`
  }, { links, title })
  await fs.writeFile(`${outDir}/${file}.html`, html)
}
