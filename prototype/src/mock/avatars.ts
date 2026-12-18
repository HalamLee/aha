import type { Gender } from './types'

// 더미 수강생 프로필 사진: 실제 사람 사진이나 외부 이미지를 쓰지 않고, 코드로 그린 얼굴 일러스트(SVG)예요.
// 번호(i)마다 배경·피부·머리 모양과 색·옷 색·안경이 달라져서 서로 다르게 보여요.

const BG = ['#d3f5e4', '#dbe9ff', '#ffe9c7', '#ffd9d2', '#e5e7eb', '#e8dcff']
const SKIN = ['#f6d5b8', '#eec09a', '#d9a074', '#b97c55', '#f9dfc6']
const HAIR = ['#2b2320', '#4a3226', '#7a4a2b', '#1f2937', '#8a5a3a', '#a1887f', '#3b2f4a']
const SHIRT = ['#00a760', '#25262b', '#4c6ef5', '#f08c00', '#e64980', '#868e96', '#0ca678']

// 머리 모양: 얼굴 뒤에 그리는 부분(back)과 얼굴 앞에 그리는 부분(front)
const STYLES: Record<Gender, { back?: string; front: string }[]> = {
  f: [
    { back: 'M32 58c-4-30 12-44 28-44s32 14 28 44c1 14 3 28-4 36H36c-7-8-5-22-4-36z', front: 'M36 48c6-3 16-12 24-14 8 2 18 11 24 14-2-14-12-24-24-24S38 34 36 48z' },
    { back: 'M33 56c-3-24 11-38 27-38s30 14 27 38c1 10 0 18-4 22H37c-4-4-5-12-4-22z', front: 'M36 46c8-4 20-14 24-14s14 8 24 14c-2-14-12-24-24-24S38 32 36 46z' },
    { back: 'M60 10a11 11 0 1 1 0 22 11 11 0 0 1 0-22z', front: 'M35 50c-2-20 10-30 25-30s27 10 25 30c-4-9-10-14-17-16-8 4-20 5-33 16z' },
    { back: 'M30 62c-6-34 12-48 30-48s36 14 30 48c2 8-2 18-8 22-2-10-4-16-6-20H44c-2 4-4 10-6 20-6-4-10-14-8-22z', front: 'M35 50c4-6 12-16 25-18 13 2 21 12 25 18-2-16-12-26-25-26S37 34 35 50z' },
  ],
  m: [
    { front: 'M35 50c-2-20 10-30 25-30s27 10 25 30c-4-9-10-14-17-16-8 4-20 5-33 16z' },
    { front: 'M35 52c-3-22 9-33 26-33 17 0 26 11 24 33-3-8-6-13-10-16-10 5-26 5-40 16z' },
    { front: 'M36 48c0-17 10-26 24-26s24 9 24 26c-6-8-14-12-24-12s-18 4-24 12z' },
    { front: 'M34 50a8 8 0 0 1 4-14 9 9 0 0 1 12-10 10 10 0 0 1 20 0 9 9 0 0 1 12 10 8 8 0 0 1 4 14c-3-6-8-10-14-11-9 4-19 4-38 11z' },
  ],
}

/** i번째 수강생의 얼굴 일러스트를 data URI(SVG)로 만들어요 */
export function makeAvatar(i: number, gender: Gender): string {
  const bg = BG[i % BG.length]
  const skin = SKIN[(i * 3 + 1) % SKIN.length]
  const hair = HAIR[(i * 5 + 2) % HAIR.length]
  const shirt = SHIRT[(i * 2 + Math.floor(i / 3)) % SHIRT.length]
  const style = STYLES[gender][(i + Math.floor(i / 2)) % 4]
  const glasses = i % 4 === 1 || i % 7 === 3
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">',
    `<rect width="120" height="120" fill="${bg}"/>`,
    `<path d="M14 122c0-26 21-40 46-40s46 14 46 40z" fill="${shirt}"/>`,
    style.back ? `<path d="${style.back}" fill="${hair}"/>` : '',
    `<rect x="50" y="68" width="20" height="20" rx="8" fill="${skin}"/>`,
    `<ellipse cx="60" cy="52" rx="24" ry="27" fill="${skin}"/>`,
    `<path d="${style.front}" fill="${hair}"/>`,
    '<circle cx="50" cy="55" r="2.6" fill="#2b2b2b"/><circle cx="70" cy="55" r="2.6" fill="#2b2b2b"/>',
    '<circle cx="43" cy="63" r="4" fill="#ff8a7a" opacity=".3"/><circle cx="77" cy="63" r="4" fill="#ff8a7a" opacity=".3"/>',
    '<path d="M53 66q7 6 14 0" stroke="#7a3b2e" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
    glasses ? '<g fill="none" stroke="#333" stroke-width="2"><circle cx="50" cy="55" r="8"/><circle cx="70" cy="55" r="8"/><path d="M58 55h4"/></g>' : '',
    '</svg>',
  ].join('')
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
