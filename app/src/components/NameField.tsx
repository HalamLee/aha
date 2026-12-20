import { Icon } from './Icon'
import { charLen } from './bits'

export function NameField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <div className="field" id="ff-name">
      <label className="label" htmlFor="nm">이름<span className="req">*</span></label>
      <p className="help" id="name-help">실명으로 입력해주세요.</p>
      <input className="input" id="nm" name="name" required autoComplete="off" value={value} aria-invalid={!!error}
        aria-describedby={error ? 'name-help name-error' : 'name-help'} onChange={(e) => onChange(e.target.value)} />
      {error && <p className="field-error" id="name-error" role="alert"><Icon name="alert" size="sm" />{error}</p>}
      <p className={`count${[...value].length >= 20 ? ' over' : ''}`}>{charLen(value)} / 20</p>
    </div>
  )
}
