import { useState } from 'react'
import { companyInitial } from '../lib/companyName'
import { isLogoUrl } from '../lib/imageUrls'

/** 회사 표시 칸: 로고 원본 주소를 그대로 불러와요. 없거나 못 불러오면 법인 표기를 뺀 첫 글자(SPEC JOB-01) */
export default function CompanyLogo({ company, logoUrl }: { company: string; logoUrl?: string }) {
  const [failed, setFailed] = useState<string>()
  const src = logoUrl && logoUrl !== failed && isLogoUrl(logoUrl) ? logoUrl : undefined
  return (
    <span className={`ic-logo${src ? ' has-img' : ''}`} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} /> : companyInitial(company)}
    </span>
  )
}
