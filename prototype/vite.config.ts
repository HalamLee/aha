import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// 로컬 서버(pnpm dev:server)의 주소. server/dev.ts의 포트와 같아요(LIVE-PLAN 2.1절: 화면 5192, 서버 8797, DB 8798).
const api = 'http://127.0.0.1:8797'

// 해시 라우팅이라 서버 설정 없이 어느 주소에서 새로고침해도 index.html 하나로 열려요.
export default defineConfig({
  base: './',
  plugins: [react()],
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
