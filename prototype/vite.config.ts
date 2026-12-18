import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 해시 라우팅이라 서버 설정 없이 어느 주소에서 새로고침해도 index.html 하나로 열려요.
export default defineConfig({
  base: './',
  plugins: [react()],
})
