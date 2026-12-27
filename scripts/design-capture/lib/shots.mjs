// 시안 HTML 파일을 데스크톱(1280)·모바일(375) 스크린샷으로 찍어요. file:// 로 열어서 서버가 필요 없어요.
import { pathToFileURL } from 'node:url'
import { viewport } from './capture.mjs'

// 창·메뉴 시안(CMP-*)과 사진 맞추기 창은 화면 높이만, 나머지는 페이지 전체를 찍어요
const fullPage = (name) => !(name.startsWith('CMP-') && name !== 'CMP-00-components') && !name.endsWith('-photo-crop')

const ATTEMPTS = 3

export async function shoot(page, outDir, names) {
  const failed = []
  for (const [width, height, tag] of [[1280, 800, 'desktop'], [375, 740, 'mobile']]) {
    await viewport(page, width, height)
    for (const name of names) {
      // ego가 가끔 스크린샷에 답하지 않아서(15초 초과) 처음부터 다시 열어 몇 번 더 시도해요
      for (let attempt = 1; ; attempt++) {
        try {
          await shootOne(page, outDir, name, tag)
          console.log(`shot ${name}-${tag}`)
          break
        } catch (e) {
          if (attempt < ATTEMPTS) continue
          failed.push(`${name}-${tag}`)
          console.log(`FAIL shot ${name}-${tag}: ${String(e.message ?? e).slice(0, 200)}`)
          break
        }
      }
    }
  }
  return failed
}

async function shootOne(page, outDir, name, tag) {
  await page.goto(pathToFileURL(`${outDir}/pages/${name}.html`).href)
  // 스크롤바를 숨기고, 나타나는 애니메이션은 바로 끝낸 모습으로 찍어요(중간에 찍히면 반투명해져요)
  await page.evaluate(() => { const st = document.createElement('style'); st.textContent = 'html{scrollbar-width:none}::-webkit-scrollbar{display:none}*,*::before,*::after{animation-duration:0s !important;animation-delay:0s !important;transition:none !important}'; document.head.appendChild(st) })
  await page.waitForFunction(() => document.fonts.ready.then(() => true), undefined, { timeout: 5000 }).catch(() => {})
  // ego 창이 가려져 있으면 새 화면을 그리지 않아 전체 페이지 캡처가 15초 초과로 멈춰요. 화면 녹화를 켜 두면 계속 그려요
  await page.cdp('Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 100, maxHeight: 100 })
  try {
    await page.screenshot({ path: `${outDir}/screens/${name}-${tag}.png`, fullPage: fullPage(name) })
  } finally {
    await page.cdp('Page.stopScreencast')
  }
}
