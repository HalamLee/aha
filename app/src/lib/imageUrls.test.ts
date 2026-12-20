/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import vercel from '../../vercel.json'
import { IMAGE_HOSTS, isImageUrl, isLogoUrl, LOGO_HOSTS } from './imageUrls'

describe('isImageUrl', () => {
  it('허용한 호스트의 https 주소만 받아요', () => {
    for (const host of IMAGE_HOSTS) expect(isImageUrl(`https://${host}/a.jpg`)).toBe(true)
    for (const bad of ['', 'http://i.ibb.co/a.png', 'https://ibb.co/a.png', 'https://evil.com/?u=https://i.ibb.co/a.png', 'https://i.ibb.co.evil.com/a', 'https://evil.com\\@i.ibb.co/a', '//i.ibb.co/a.png'])
      expect(isImageUrl(bad), bad).toBe(false)
  })
})

describe('isLogoUrl', () => {
  it('로고 호스트의 https 주소만 받아요', () => {
    expect(LOGO_HOSTS.length).toBeGreaterThan(0)
    for (const host of LOGO_HOSTS) expect(isLogoUrl(`https://${host}/a.png`)).toBe(true)
    const [host] = LOGO_HOSTS
    for (const bad of ['', `http://${host}/a.png`, `https://${host}.evil.com/a.png`, `https://u@${host}/a.png`, `https://${host}:8443/a.png`, `https://${host}/a b.png`, `https://${host}/${'a'.repeat(500)}`, 'data:image/png;base64,AAAA', 'https://images.example.com/a.png'])
      expect(isLogoUrl(bad), bad).toBe(false)
  })
})

describe('배포 CSP(vercel.json)', () => {
  const csp = vercel.headers[0]!.headers.find((h) => h.key === 'Content-Security-Policy')!.value
  const imgSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('img-src '))!.split(' ').slice(1)

  it('img-src에 이미지 공고·로고 호스트가 빠짐없이 있고, 그 밖의 새 출처나 전체 허용은 없어요', () => {
    const analytics = ["'self'", 'data:', 'blob:', 'https://*.google-analytics.com', 'https://*.googletagmanager.com']
    expect(imgSrc.filter((s) => !analytics.includes(s)).sort()).toEqual([...new Set([...IMAGE_HOSTS, ...LOGO_HOSTS])].map((h) => `https://${h}`).sort())
    expect(imgSrc).not.toContain('https:')
    expect(imgSrc).not.toContain('*')
  })
})
