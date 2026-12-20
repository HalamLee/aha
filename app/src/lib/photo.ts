// 프로필 사진 올리기: 이미지 파일만, 5MB 이하. 사용자가 고른 정사각형 부분을 256px로 줄여 dataURL(JPEG)로 바꿔요.
// 프로토타입은 이 값을 localStorage에만 저장해요(실제 서비스에서는 파일 저장소로 바뀌는 자리).

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024
export const PHOTO_SIZE = 256
export const MAX_ZOOM = 4

/** 자를 부분: 확대 배율과 가운데 점(원본 화소) */
export interface Crop { zoom: number; x: number; y: number }
export interface Size { width: number; height: number }

export type PhotoResult = { ok: true; image: ImageBitmap } | { ok: false; reason: string }

const READ_ERROR = '사진을 읽지 못했어요. 다른 사진으로 해 보세요'

export async function loadPhoto(file: File): Promise<PhotoResult> {
  if (!file.type.startsWith('image/')) return { ok: false, reason: '이미지 파일만 올릴 수 있어요' }
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, reason: '5MB 이하 사진만 올릴 수 있어요' }
  try {
    return { ok: true, image: await createImageBitmap(file) }
  } catch {
    return { ok: false, reason: READ_ERROR }
  }
}

export const cropSide = (image: Size, zoom: number) => Math.min(image.width, image.height) / zoom

/** 배율은 1~4배, 자르는 정사각형은 사진 밖으로 나가지 않게 */
export function clampCrop(image: Size, crop: Crop): Crop {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom))
  const half = cropSide(image, zoom) / 2
  const fit = (v: number, max: number) => Math.min(max - half, Math.max(half, v))
  return { zoom, x: fit(crop.x, image.width), y: fit(crop.y, image.height) }
}

/** 미리보기와 저장이 같은 그림을 그려요 */
export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: Crop): boolean {
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  const side = cropSide(image, crop.zoom)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, canvas.width, canvas.height)
  return true
}

export function cropToDataUrl(image: ImageBitmap, crop: Crop): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PHOTO_SIZE
  return drawCrop(canvas, image, crop) ? canvas.toDataURL('image/jpeg', 0.85) : null
}
