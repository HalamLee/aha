// run.mjs가 ego-browser 안에서 부르는 본체. 설정은 cfg로 받아요(ego 스크립트는 환경 변수를 못 읽어요).
import { SCREENS } from '../screens/index.mjs'
import { go, persona, resetDemo, save, setup, viewport } from './capture.mjs'
import { shoot } from './shots.mjs'

async function captureScreen(page, { app, out }, screen) {
  await resetDemo(page, app)
  await viewport(page, screen.width ?? 1280, 800)
  await persona(page, app, screen.who)
  if (screen.before) await screen.before({ page, app })
  await go(page, app, screen.path)
  if (screen.after) await screen.after({ page, app })
  await save(page, `${out}/pages`, screen.file, screen.title)
}

/** cfg: { app, out, space, capture: 파일 이름[], shots: 파일 이름[] } */
export async function main(cfg) {
  const exists = (await listTaskSpaces()).some((s) => s.name === cfg.space)
  const task = await (exists ? useTaskSpace(cfg.space) : createTaskSpace(cfg.space))
  // 도중에 멈춘 실행이 남긴 작업 공간에는 p1이 없을 수 있어요
  const page = (await task.pages())[0] ?? await task.newPage()
  await setup(page)

  const failed = []
  for (const name of cfg.capture) {
    try {
      await captureScreen(page, cfg, SCREENS.find((s) => s.file === name))
      console.log(`ok ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${String(e.message ?? e).slice(0, 200)}`)
    }
  }
  // 캡처에 실패한 화면은 예전 파일이 남아 있을 수 있어서 스크린샷에서 빼요
  const shotFailed = await shoot(page, cfg.out, cfg.shots.filter((n) => !failed.includes(n)))
  console.log('DESIGN_CAPTURE_RESULT ' + JSON.stringify({ captured: cfg.capture.length - failed.length, failed, shotFailed }))
}
