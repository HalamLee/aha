// 프로필 사진 올리기: 이미지 파일만, 5MB 이하. 가운데를 정사각형으로 잘라 256px로 줄인 뒤 dataURL(JPEG)로 바꿔요.
// 프로토타입은 이 값을 localStorage에만 저장해요(실제 서비스에서는 파일 저장소로 바뀌는 자리).

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024
export const PHOTO_SIZE = 256

export type PhotoResult = { ok: true; dataUrl: string } | { ok: false; reason: string }

export async function photoToDataUrl(file: File): Promise<PhotoResult> {
  if (!file.type.startsWith('image/')) return { ok: false, reason: '이미지 파일만 올릴 수 있어요' }
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, reason: '5MB 이하 사진만 올릴 수 있어요' }
  try {
    const bmp = await createImageBitmap(file)
    const side = Math.min(bmp.width, bmp.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = PHOTO_SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx) return { ok: false, reason: '사진을 읽지 못했어요. 다른 사진으로 해 보세요' }
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE)
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
    bmp.close()
    return { ok: true, dataUrl: canvas.toDataURL('image/jpeg', 0.85) }
  } catch {
    return { ok: false, reason: '사진을 읽지 못했어요. 다른 사진으로 해 보세요' }
  }
}
