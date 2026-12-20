// 이미지 공고(SPEC ADMIN-01·JOB-05): 이미지 파일은 저장하지 않고 원본 주소만 담아요. 아래 호스트의 https 주소만 받아요.
// 서버 검사와 화면이 같이 써요. 호스트를 더하거나 빼면 vercel.json CSP의 img-src도 같이 고쳐요(imageUrls.test.ts가 확인해요).
export const IMAGE_HOSTS = [
  'pds.saramin.co.kr',
  'www.saraminimage.co.kr', // 사람인이 만든 공고 디자인 그림
  'imgraph.jobkorea.co.kr',
  'file1.jobkorea.co.kr',
  'file2.jobkorea.co.kr',
  'imgs.jobkorea.co.kr', // file2의 외부 그림 중계 주소가 여기로 넘겨요(CSP는 넘겨받는 곳도 검사해요)
  'imgur.com',
  'i.imgur.com',
  'i.ibb.co',
  's3.ap-northeast-2.amazonaws.com',
  'ktp-image.s3.ap-northeast-2.amazonaws.com',
  'd3ec0ppy6nmwhq.cloudfront.net',
  'tarasoft.kr',
  'cdn.jsfuture.co.kr',
  'gi.esmplus.com',
  'opening-attachments.greetinghr.com',
  'cdn.imweb.me',
  'public.unitblack.co.kr',
  'img.chutcha.kr',
  'lh3.googleusercontent.com',
  'img.ezwelmind.co.kr',
  'storage.googleapis.com', // 채용 홈페이지가 올려 둔 직무 소개 그림
]

/** 공고 하나에 담는 이미지 주소 수 */
export const IMAGE_MAX = 10

export const isImageUrl = (url: string): boolean => isAllowed(url, IMAGE_HOSTS)

function isAllowed(url: string, hosts: string[]): boolean {
  if (url.length > 500 || !/^https:\/\/[^\s\\\u0000-\u001f\u007f]+$/.test(url)) return false
  try {
    const u = new URL(url)
    return hosts.includes(u.host) && !u.username && !u.password // host에는 기본이 아닌 포트가 붙어요
  } catch {
    return false
  }
}
