import { useEffect, useState } from 'react'
import { DevOnlyInfo } from '../components/DevOnlyInfo'
import { Icon } from '../components/Icon'
import { Dialog, useUi } from '../components/Ui'
import { api, ApiError } from '../live/api'
import type { GeekNewsCandidate, GeekNewsCollectResponse, GeekNewsCollectStatus, GeekNewsPublishableResponse, PublishResponse } from '../live/contract'
import { stampTime } from '../lib/time'

// 실제 모드(live)의 GeekNews 지금 읽기 · 운영계 게시. 운영(aha-sesac)은 직접 읽지 않고, 개발계에서 읽어 운영으로 게시해요.
const DEV_ADMIN_URL = 'https://aha-sesac-dev.vercel.app/admin'
/** 개발계 배포인지(VITE_APP_ENV=preview). 운영에는 이 값이 없어요. */
/** 요즘IT는 글마다 5초 간격으로 읽어서 한 번에 1분 가까이 걸려요. 공통 제한(20초)보다 길게 기다려요 */
const COLLECT_TIMEOUT_MS = 120_000
const SEND_MAX = 20 // 서버가 게시 한 번에 받는 개수(server/routes/adminPublish.ts의 PUBLISH_MAX)
export const isDevEnv = () => import.meta.env.VITE_APP_ENV === 'preview'

export const PROD_NOTICE = "운영계에서는 GeekNews를 직접 읽지 않아요. 개발계 관리자에서 '지금 읽기' 후 '운영계로 게시하기'를 눌러 주세요."

export const DEMO_PUBLISH_NOTICE = '데모라 실제로 운영계에 게시하지 않아요'

/** 데모의 "운영계로 게시하기" 창에 보이는 가짜 후보 */
const DEMO_CANDIDATES: GeekNewsCandidate[] = [
  { id: 'demo-1', title: '작은 팀이 결제 실패율을 절반으로 줄인 방법', url: 'https://example.com/news/demo-1', publishedAt: '2026-12-18T06:40:00+09:00', platform: 'geeknews', hasInsight: true },
  { id: 'demo-2', title: '기획자가 알아 두면 좋은 오픈뱅킹 API 읽는 법', url: 'https://example.com/news/demo-2', publishedAt: '2026-12-18T05:10:00+09:00', platform: 'yozm', hasInsight: true },
  { id: 'demo-3', title: '사이드 프로젝트를 끝까지 마치는 일정 관리 습관', url: 'https://example.com/news/demo-3', publishedAt: '2026-12-17T21:30:00+09:00', platform: 'geeknews', hasInsight: false },
  { id: 'demo-4', title: '요구사항 정의서, 어디까지 써야 할까', url: 'https://example.com/news/demo-4', publishedAt: '2026-12-17T10:00:00+09:00', platform: 'yozm', hasInsight: true },
]

/** 데모의 지금 읽기 · 운영계로 게시하기. 개발계와 모양만 같고 서버를 부르거나 데이터를 바꾸지 않아요 */
export function DemoGeekNewsActions() {
  const ui = useUi()
  const [publishing, setPublishing] = useState(false)
  return (
    <div className="collect-actions">
      <button className="btn btn-strong" onClick={() => ui.toast('데모라 실제로 새 글을 읽어 오지 않아요')}><Icon name="refresh" size="sm" />지금 읽기</button>
      <button className="btn btn-secondary" onClick={() => setPublishing(true)}><Icon name="external" size="sm" />운영계로 게시하기</button>
      <DevOnlyInfo what="GeekNews·요즘IT 새 글을 바로 읽어 오고, 읽은 글을 골라 운영계로 올리는 기능이에요." />
      <p className="help collect-status" role="status">데모 · 실제로 읽거나 게시하지 않아요</p>
      {publishing && <PublishDialog demo onClose={() => setPublishing(false)} />}
    </div>
  )
}

export function LiveGeekNewsActions() {
  const ui = useUi()
  const [busy, setBusy] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [status, setStatus] = useState<GeekNewsCollectStatus | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const dev = isDevEnv()

  const loadStatus = () => api<GeekNewsCollectStatus>('GET', '/api/admin/geeknews/collect-status').then(setStatus, () => {})
  useEffect(() => { if (dev) void loadStatus() }, [dev])
  // 쓸 수 있는 시각이 되면 버튼이 저절로 열리게 시계를 맞춰요
  const availableMs = status?.availableAt ? new Date(status.availableAt).getTime() : 0
  useEffect(() => {
    if (availableMs <= Date.now()) return
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [availableMs])
  const waitMin = availableMs > now ? Math.ceil((availableMs - now) / 60_000) : 0

  if (!dev) {
    return (
      <div className="collect-actions">
        <button className="btn btn-strong" onClick={() => ui.toast(PROD_NOTICE)}><Icon name="refresh" size="sm" />지금 읽기</button>
        <a className="btn btn-secondary" href={DEV_ADMIN_URL} target="_blank" rel="noreferrer">개발계 관리자 열기</a>
      </div>
    )
  }

  const collect = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await api<GeekNewsCollectResponse>('POST', '/api/admin/geeknews/collect', undefined, COLLECT_TIMEOUT_MS)
      void loadStatus()
      setNow(Date.now())
      const names = { geeknews: 'GeekNews', yozm: '요즘IT' }
      const fail = r.failed.length ? ` (${r.failed.map((k) => names[k]).join('·')}는 읽지 못했어요)` : ''
      const more = r.deferred ? ` 요즘IT는 ${r.deferred}건이 남아 다음에 이어서 읽어요.` : ''
      ui.toast((r.inserted > 0 ? `새 글 ${r.inserted}건을 읽었어요. 운영에 올리려면 게시 버튼을 눌러 주세요` : '새로 읽을 글이 없어요') + fail + more)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'too_many') {
        void loadStatus()
        setNow(Date.now())
        ui.toast('지금 읽기는 10분에 한 번 쓸 수 있어요. 아래 안내의 시각 이후에 다시 눌러 주세요')
      } else ui.toast('GeekNews 피드를 읽지 못했어요. 잠시 뒤에 다시 시도해 주세요')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="collect-actions">
      <button className="btn btn-strong" onClick={collect} disabled={busy || waitMin > 0}><Icon name="refresh" size="sm" />{busy ? '읽는 중… (최대 1분)' : '지금 읽기'}</button>
      <button className="btn btn-secondary" onClick={() => setPublishing(true)}><Icon name="external" size="sm" />운영계로 게시하기</button>
      <p className="help collect-status" role="status">
        {status?.lastRunAt
          ? <>마지막 지금 읽기 {stampTime(status.lastRunAt)}{waitMin > 0 ? <> · <b>{stampTime(status.availableAt!)}</b>부터 다시 쓸 수 있어요 ({waitMin}분 남음)</> : ' · 지금 읽을 수 있어요'}</>
          : '최근 2시간 안에 지금 읽기를 한 기록이 없어요 · 지금 읽을 수 있어요'}
      </p>
      {publishing && <PublishDialog onClose={() => setPublishing(false)} />}
    </div>
  )
}

function PublishDialog({ onClose, demo = false }: { onClose: () => void; demo?: boolean }) {
  const ui = useUi()
  const [items, setItems] = useState<GeekNewsCandidate[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let alive = true
    const load = demo ? Promise.resolve({ items: DEMO_CANDIDATES }) : api<GeekNewsPublishableResponse>('GET', '/api/admin/geeknews/publishable')
    load.then(
      (r) => { if (alive) { setItems(r.items); setPicked(new Set(r.items.map((i) => i.id))) } },
      () => { if (alive) setFailed(true) },
    )
    return () => { alive = false }
  }, [demo])

  const toggle = (id: string) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const publish = async () => {
    if (!picked.size || sending) return
    if (demo) { ui.toast(DEMO_PUBLISH_NOTICE); return onClose() }
    setSending(true)
    const ids = [...picked]
    const sum: PublishResponse = { inserted: 0, skipped: 0, failed: 0 }
    try {
      for (let i = 0; i < ids.length; i += SEND_MAX) {
        const r = await api<PublishResponse>('POST', '/api/admin/publish/news', { ids: ids.slice(i, i + SEND_MAX) })
        sum.inserted += r.inserted; sum.skipped += r.skipped; sum.failed += r.failed
      }
      const extra = [sum.skipped ? `이미 있던 ${sum.skipped}건은 건너뜀` : '', sum.failed ? `운영이 받지 않은 ${sum.failed}건` : ''].filter(Boolean).join(', ')
      ui.toast(`운영계에 ${sum.inserted}건을 게시했어요${extra ? ` (${extra})` : ''}`)
      onClose()
    } catch {
      ui.toast(sum.inserted ? `${sum.inserted}건을 게시한 뒤 멈췄어요. 잠시 뒤에 다시 시도해 주세요` : '운영계에 게시하지 못했어요. 잠시 뒤에 다시 시도해 주세요')
      setSending(false)
    }
  }

  return (
    <Dialog onClose={onClose} labelId="geeknews-publish-title" className="publish-dlg">
      <h2 id="geeknews-publish-title">운영계로 게시하기</h2>
      {failed && <p role="alert">운영계에 없는 글을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.</p>}
      {!failed && items === null && <p>불러오는 중이에요…</p>}
      {items !== null && items.length === 0 && <p>운영계에 올릴 새 글이 없어요.</p>}
      {items !== null && items.length > 0 && (
        <>
          <p className="help">운영계에 아직 없는 GeekNews·요즘IT 글이에요. 올릴 글을 골라 주세요. ({picked.size}/{items.length}건 선택)</p>
          <ul className="publish-list">{items.map((i) => (
            <li key={i.id}>
              <label>
                <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                <span className="src-pill">{i.platform === 'yozm' ? '요즘IT' : 'GeekNews'}</span>{!i.hasInsight && <span className="src-pill no-insight">인사이트 없음</span>}
                <span className="t">{i.title}</span>
                <span className="muted">{stampTime(i.publishedAt)}</span>
              </label>
            </li>
          ))}</ul>
          <div className="dlg-actions">
            <button className="btn btn-strong" onClick={publish} disabled={!picked.size || sending}>{sending ? '게시 중…' : `선택한 ${picked.size}건 게시`}</button>
          </div>
        </>
      )}
    </Dialog>
  )
}
