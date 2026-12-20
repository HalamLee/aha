import { Icon } from './Icon'
import { charLen } from './bits'
import { NAME_MAX } from '../lib/textRules'

export function NameField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <div className="field" id="ff-name">
      <label className="label" htmlFor="nm">이름<span className="req">*</span></label>
      <p className="help" id="name-help">실명으로 입력해주세요.</p>
      <input className="input" id="nm" name="name" required autoComplete="off" value={value} aria-invalid={!!error}
        aria-describedby={error ? 'name-help name-error' : 'name-help'} onChange={(e) => {
          // 최대 글자 수를 넘겨 적지는 못해요. 예전의 긴 이름은 줄여 갈 수 있어요
          const n = [...e.target.value.trim()].length
          if (n <= NAME_MAX || n < [...value.trim()].length) onChange(e.target.value)
        }} />
      {error && <p className="field-error" id="name-error" role="alert"><Icon name="alert" size="sm" />{error}</p>}
      <p className={`count${[...value.trim()].length >= NAME_MAX ? ' over' : ''}`}>{charLen(value.trim())} / {NAME_MAX}</p>
    </div>
  )
}
