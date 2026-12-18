import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// 로컬 서버(pnpm dev:server)의 주소. server/dev.ts의 포트와 같아요(LIVE-PLAN 2.1절: 화면 5192, 서버 8797, DB 8798).
const api = 'http://127.0.0.1:8797'

/** index.html의 데모 문구를 실제 모드(VITE_APP_MODE=live)로 빌드할 때만 바꿔요(LIVE-PLAN 5.2절).
 *  링크 미리보기는 자바스크립트를 실행하지 않아서 빌드 때 바꿔야 해요. 바꿀 글자를 못 찾으면 빌드를 멈춰요(데모 문구가 실제 배포에 남지 않게). */
const LIVE_HTML: [string, string][] = [
  ['<!-- 프로토타입: 검색 엔진에 노출하지 않아요. 분석 도구(GA4·Amplitude)는 넣지 않았어요. -->', '<!-- 검색 엔진에 노출하지 않아요. -->'],
  [' (프로토타입 · 모든 데이터는 가짜예요)', ''],
  ['<title>아하 · 프로토타입</title>', '<title>아하</title>'],
]
function modeHtml(): Plugin {
  let live = false
  return {
    name: 'aha-mode-html',
    configResolved(config) { live = config.env.VITE_APP_MODE === 'live' },
    transformIndexHtml(html) {
      if (!live) return html
      return LIVE_HTML.reduce((out, [from, to]) => {
        if (!out.includes(from)) throw new Error(`index.html에서 바꿀 글자를 찾지 못했어요: ${from}`)
        return out.replace(from, to)
      }, html)
    },
  }
}

// 해시 라우팅이라 서버 설정 없이 어느 주소에서 새로고침해도 index.html 하나로 열려요.
export default defineConfig({
  base: './',
  plugins: [react(), modeHtml()],
  // 실제 모드 화면(pnpm dev:live)이 부르는 /api와 가짜 구글 로그인(/dev)을 로컬 서버로 넘겨요. 데모는 부르지 않아요.
  server: { proxy: { '/api': api, '^/dev/': api } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['tests/server/**/*.test.ts'],
          // 파일마다 로컬 DB를 켜요. 컴퓨터가 바쁘면 기본값 10초를 넘겨요.
          hookTimeout: 60_000,
          testTimeout: 20_000,
        },
      },
    ],
  },
})
