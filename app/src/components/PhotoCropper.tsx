import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { clampCrop, cropSide, cropToDataUrl, drawCrop, MAX_ZOOM, type Crop } from '../lib/photo'
import { Dialog } from './Ui'

// 프로필 사진 크기 조절·자르기 창: 끌어서(또는 화살표 키) 옮기고, 슬라이더로 확대해요

const VIEW = 560 // 미리보기 화소(화면에는 280px로 보여요)
const STEP = 12 // 화살표 키 한 번에 옮기는 화면 px

export function PhotoCropper({ image, onCancel, onApply }: { image: ImageBitmap; onCancel: () => void; onApply: (dataUrl: string | null) => void }) {
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: image.width / 2, y: image.height / 2 })
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => { if (canvas.current) drawCrop(canvas.current, image, crop) }, [image, crop])

  // 사진을 끈 방향으로 따라오게 해요(자르는 곳은 반대로 움직여요)
  const move = (dx: number, dy: number) => {
    const shown = canvas.current?.clientWidth || VIEW / 2
    setCrop((c) => {
      const scale = cropSide(image, c.zoom) / shown
      return clampCrop(image, { ...c, x: c.x - dx * scale, y: c.y - dy * scale })
    })
  }
  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId) // 창 밖에서 손을 떼도 창이 닫히지 않게
    last.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!last.current) return
    move(e.clientX - last.current.x, e.clientY - last.current.y)
    last.current = { x: e.clientX, y: e.clientY }
  }
  const stop = () => { last.current = null }
  const onKeyDown = (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key]
    if (!d) return
    e.preventDefault()
    move(d[0], d[1])
  }

  return (
    <Dialog onClose={onCancel} labelId="crop-t">
      <h2 id="crop-t">사진 맞추기</h2>
      <p>끌어서 위치를 옮기고, 아래 막대로 크기를 조절해요.</p>
      <div className="crop-view">
        <canvas ref={canvas} width={VIEW} height={VIEW} tabIndex={0} role="img" aria-label="자를 부분 미리보기. 화살표 키로 옮길 수 있어요"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={stop} onPointerCancel={stop} onKeyDown={onKeyDown} />
      </div>
      <input className="crop-zoom" type="range" aria-label="사진 크기" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom}
        onChange={(e) => { const zoom = Number(e.target.value); setCrop((c) => clampCrop(image, { ...c, zoom })) }} />
      <div className="dlg-actions row2">
        <button type="button" className="btn btn-secondary btn-lg" onClick={onCancel}>취소</button>
        <button type="button" className="btn btn-strong btn-lg" onClick={() => onApply(cropToDataUrl(image, crop))}>적용</button>
      </div>
    </Dialog>
  )
}
