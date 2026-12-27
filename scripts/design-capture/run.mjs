#!/usr/bin/env node
// 시안 캡처 진입점. 사용법은 같은 폴더의 README.md를 보세요.
//   node scripts/design-capture/run.mjs [--only 이름1,이름2] [--no-shots | --shots-only] [--list]
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { SCREENS } from './screens/index.mjs'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const DESIGN = path.join(REPO, 'design')

const fail = (message) => { console.error(message); process.exit(1) }

const { values: opt } = parseArgs({
  options: {
    only: { type: 'string' },
    'no-shots': { type: 'boolean' },
    'shots-only': { type: 'boolean' },
    list: { type: 'boolean' },
  },
})
if (opt.list) {
  console.log(SCREENS.map((s) => s.file).join('\n'))
  process.exit(0)
}
if (opt['no-shots'] && opt['shots-only']) fail('--no-shots와 --shots-only는 같이 쓸 수 없어요.')

const app = (process.env.DESIGN_CAPTURE_APP || 'http://localhost:5190').replace(/\/+$/, '')
const out = path.resolve(process.env.DESIGN_CAPTURE_OUT || DESIGN)
const only = (opt.only ?? process.env.ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean)

await fs.mkdir(path.join(out, 'pages'), { recursive: true })
await fs.mkdir(path.join(out, 'screens'), { recursive: true })
const pages = (await fs.readdir(path.join(out, 'pages'))).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5))

// --shots-only는 이미 있는 HTML(손으로 만든 CMP-00 등 포함)을, 그 밖에는 화면 목록의 이름을 골라요
const known = opt['shots-only'] ? pages : SCREENS.map((s) => s.file)
const unknown = only.filter((n) => !known.includes(n))
if (unknown.length) fail(`모르는 화면 이름이에요: ${unknown.join(', ')}\n이름 목록: node scripts/design-capture/run.mjs --list`)

const capture = opt['shots-only'] ? [] : only.length ? only : SCREENS.map((s) => s.file)
const shots = opt['no-shots'] ? [] : only.length ? only : [...new Set([...pages, ...capture])].sort()

if (capture.length) {
  // 실제 모드 앱을 찍으면 실제 회원 데이터가 시안에 남을 수 있어서 데모인지 먼저 확인해요
  const html = await fetch(app + '/').then((r) => r.text()).catch(() => null)
  if (html === null) fail(`앱에 연결할 수 없어요: ${app}\n데모 앱을 먼저 켜 주세요: cd app && pnpm dev`)
  if (!html.includes('<title>아하 · 데모</title>')) fail(`데모 모드 앱이 아니에요: ${app}\n데모 모드(cd app && pnpm dev)에서만 캡처해요.`)
}

// 다른 폴더에 만들 때도 스크린샷에 스타일이 입혀지도록 CSS를 복사해요(있으면 그대로 둬요)
if (out !== DESIGN) {
  for (const css of ['tokens.css', 'components.css']) {
    await fs.copyFile(path.join(DESIGN, css), path.join(out, css), fs.constants.COPYFILE_EXCL).catch((e) => { if (e.code !== 'EEXIST') throw e })
  }
}

/** 코드를 ego-browser nodejs의 표준 입력으로 실행하고, 출력을 그대로 보여 주면서 모아요 */
const ego = (code) => new Promise((resolve) => {
  const child = spawn('ego-browser', ['nodejs'], { stdio: ['pipe', 'pipe', 'pipe'] })
  let output = ''
  // ego는 스크립트의 console.log를 표준 오류로, 작업 공간 상태를 표준 출력으로 내보내요
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk) => { output += chunk; process.stdout.write(chunk) })
  child.on('error', (e) => fail(`ego-browser를 실행할 수 없어요: ${e.message}`))
  child.on('close', (status) => resolve({ status, output }))
  child.stdin.end(code)
})

const space = `aha design capture (${new URL(app).host})`
const session = new URL('./lib/session.mjs', import.meta.url).href
console.log(`앱: ${app}\n출력: ${out}\n캡처 ${capture.length}개, 스크린샷 ${shots.length}개`)

const { status, output } = await ego(`const { main } = await import(${JSON.stringify(session)})\nawait main(${JSON.stringify({ app, out, space, capture, shots })})\n`)
const line = output.match(/^DESIGN_CAPTURE_RESULT (.*)$/m)
if (status !== 0 || !line) fail(`\n도중에 멈췄어요. ego 작업 공간 "${space}"이 남아 있을 수 있어요.`)

// ego는 작업 공간 정리를 별도 실행으로 해요
await ego(`const task = await useTaskSpace(${JSON.stringify(space)})\nawait task.finish({ keep: [] })\n`)

const result = JSON.parse(line[1])
if (capture.length) console.log(`\n캡처 성공 ${result.captured}/${capture.length}`)
if (result.failed.length) console.log(`캡처 실패: ${result.failed.join(', ')}`)
if (result.shotFailed.length) console.log(`스크린샷 실패: ${result.shotFailed.join(', ')}`)
process.exitCode = result.failed.length || result.shotFailed.length ? 1 : 0
