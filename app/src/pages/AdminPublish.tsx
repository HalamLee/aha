import { useCallback, useEffect, useState } from 'react'
import { DevOnlyInfo } from '../components/DevOnlyInfo'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { api } from '../live/api'
import type { PublishKind, PublishResponse, PublishStatusResponse } from '../live/contract'
import { useStore } from '../store/AppStore'
import { DEMO_PUBLISH_NOTICE, isDevEnv } from './AdminGeeknews'

// 개발계 관리자 표의 "운영 게시": 운영계에 올라갔는지 보여 주고, 한 건 또는 고른 여러 건을 운영계로 게시해요.
// 실제 모드(live)의 개발계에서 켜지고, 운영에서는 아무것도 그리지 않아요. 데모는 모양만 보여 주고 서버를 부르지 않아요.
const SEND_MAX = 20 // 서버가 한 번에 받는 개수

type Known = 'yes' | 'no' | 'unknown' | 'loading'

/** 데모의 가짜 게시 여부: 세 건 중 한 건꼴로 "게시됨". id로 정해서 정렬이나 쪽을 바꿔도 같은 글은 그대로예요 */
const demoPublished = (id: string) => [...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 3 === 0

export function usePublish(kind: PublishKind, ids: string[]) {
  const { mode } = useStore()
  const ui = useUi()
  const demo = mode === 'demo'
  const enabled = demo || (mode === 'live' && isDevEnv())
  const [published, setPublished] = useState<Set<string> | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const key = ids.join(',')

  const refresh = useCallback(async () => {
    if (!enabled || !ids.length) return
    if (demo) return setPublished(new Set(ids.filter(demoPublished)))
    setFailed(false)
    try {
      const r = await api<PublishStatusResponse>('POST', '/api/admin/publish/status', { kind, ids })
      setPublished(new Set(r.published))
    } catch {
      setPublished(null)
      setFailed(true)
    }
    // ids 대신 key로 비교해요(같은 내용이면 다시 부르지 않아요)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, demo, kind, key])

  useEffect(() => { setPublished(null); void refresh() }, [refresh])

  const known = (id: string): Known => (failed ? 'unknown' : published === null ? 'loading' : published.has(id) ? 'yes' : 'no')

  const publish = async (targets: string[]) => {
    if (!targets.length || busy) return
    if (demo) { setPicked(new Set()); return ui.toast(DEMO_PUBLISH_NOTICE) }
    setBusy(true)
    const sum: PublishResponse = { inserted: 0, skipped: 0, failed: 0 }
    try {
      for (let i = 0; i < targets.length; i += SEND_MAX) {
        const r = await api<PublishResponse>('POST', `/api/admin/publish/${kind}`, { ids: targets.slice(i, i + SEND_MAX) })
        sum.inserted += r.inserted; sum.skipped += r.skipped; sum.failed += r.failed
      }
      const extra = [sum.skipped ? `이미 있던 ${sum.skipped}건은 건너뜀` : '', sum.failed ? `운영이 받지 않은 ${sum.failed}건` : ''].filter(Boolean).join(', ')
      ui.toast(`운영계에 ${sum.inserted}건을 게시했어요${extra ? ` (${extra})` : ''}`)
    } catch {
      ui.toast(sum.inserted ? `${sum.inserted}건을 게시한 뒤 멈췄어요. 잠시 뒤에 다시 시도해 주세요` : '운영계에 게시하지 못했어요. 잠시 뒤에 다시 시도해 주세요')
    } finally {
      setPicked(new Set())
      setBusy(false)
      void refresh()
    }
  }

  const toggle = (id: string) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const open = ids.filter((id) => known(id) !== 'yes')
  const toggleAll = () => setPicked((prev) => (open.every((id) => prev.has(id)) ? new Set() : new Set(open)))
  return { enabled, demo, busy, picked, known, publish, toggle, toggleAll, allPicked: open.length > 0 && open.every((id) => picked.has(id)), extraCols: enabled ? 2 : 0 }
}

export type Publish = ReturnType<typeof usePublish>

/** 표 위: 고른 글을 한 번에 게시 */
export function PublishBar({ pub }: { pub: Publish }) {
  if (!pub.enabled) return null
  return (
    <div className="publish-bar">
      <button className="btn btn-secondary btn-sm" disabled={!pub.picked.size || pub.busy} onClick={() => pub.publish([...pub.picked])}>
        <Icon name="external" size="sm" />{pub.busy ? '게시 중…' : `선택한 ${pub.picked.size}건 운영계에 게시`}
      </button>
      {pub.demo && <DevOnlyInfo what="고른 글을 운영계로 한 번에 올리는 기능이에요." />}
      <span className="help">운영계에 아직 없는 글만 올라가요. 같은 글을 다시 올려도 중복되지 않아요.</span>
    </div>
  )
}

export function PublishHead({ pub }: { pub: Publish }) {
  if (!pub.enabled) return null
  return <><th style={{ width: 40 }}><input type="checkbox" aria-label="이 쪽 전체 선택" checked={pub.allPicked} onChange={pub.toggleAll} /></th></>
}
export function PublishHeadStatus({ pub }: { pub: Publish }) {
  return pub.enabled ? <th>운영 게시{pub.demo && <DevOnlyInfo what="운영계에 이미 올라갔는지 보여 주는 열이에요." />}</th> : null
}

export function PublishCheck({ pub, id }: { pub: Publish; id: string }) {
  if (!pub.enabled) return null
  return <td><input type="checkbox" aria-label="운영계에 게시할 글로 선택" disabled={pub.known(id) === 'yes'} checked={pub.picked.has(id)} onChange={() => pub.toggle(id)} /></td>
}

const LABEL: Record<Known, string> = { yes: '게시됨', no: '아직 안 올림', unknown: '확인 불가', loading: '확인 중…' }
export function PublishCell({ pub, id }: { pub: Publish; id: string }) {
  if (!pub.enabled) return null
  const k = pub.known(id)
  return <td><span className={`status${k === 'yes' ? '' : ' off'}`}>{LABEL[k]}</span></td>
}

/** 행 끝 버튼 */
export function PublishButton({ pub, id }: { pub: Publish; id: string }) {
  if (!pub.enabled) return null
  const k = pub.known(id)
  return <button className="btn btn-secondary btn-sm" disabled={k === 'yes' || pub.busy} onClick={() => pub.publish([id])}>{k === 'yes' ? '게시됨' : '운영에 게시'}</button>
}
