import { describe, expect, it } from 'vitest'
import { parseJobText, parseRawText } from './rawtext'

const h = (text: string) => ({ t: 'h', text })
const h3 = (text: string) => ({ t: 'h', text, sub: true })
const p = (text: string) => ({ t: 'p', text })
const ul = (...items: string[]) => ({ t: 'ul', items })
const ol = (...items: string[]) => ({ t: 'ol', items })

describe('parseJobText — 채용공고 원문', () => {
  it('자주 쓰는 소제목 낱말은 대괄호가 없어도 소제목이에요', () => {
    expect(parseJobText('업무상세\n- 기획\n지원자격\n- 경력\n우대조건 :\n- 금융')).toEqual(
      [h('업무상세'), ul('기획'), h('지원자격'), ul('경력'), h('우대조건'), ul('금융')])
    expect(parseJobText('이런 분들을 찾고 있어요 (지원 자격)\n- 성실')).toEqual([h('이런 분들을 찾고 있어요 (지원 자격)'), ul('성실')])
  })

  it('특수기호·그림문자·괄호로 감싼 줄도 소제목이에요', () => {
    for (const [line, text] of [
      ['📋 주요업무', '📋 주요업무'], ['🛎️ 유의사항', '🛎️ 유의사항'], ['📋 본부 소개(플랫폼개발본부)', '📋 본부 소개(플랫폼개발본부)'],
      ['■ 담당업무', '담당업무'], ['■우대사항', '우대사항'], ['▶ 주요 업무', '주요 업무'], ['∣담당업무', '담당업무'], ['| What We Do', 'What We Do'],
      ['### 주요 업무', '주요 업무'], ['【 팀과 역할 】', '팀과 역할'], ['<업무환경>', '업무환경'], ['＜꼭 확인해주세요!＞', '꼭 확인해주세요!'], ['[ 우대 사항 ]', '우대 사항'],
    ]) expect(parseJobText(`${line}\n내용`), line).toEqual([h(text!), p('내용')])
  })

  it('낱말이 없는 기호 줄은 아래에 다른 글머리 목록이 올 때만 소제목이에요', () => {
    expect(parseJobText('■ 면접 때 함께 나눠요\nㆍ하나')).toEqual([h('면접 때 함께 나눠요'), ul('하나')])
    expect(parseJobText('● 웹 서비스 기획\n● UI 설계')).toEqual([ul('웹 서비스 기획', 'UI 설계')])
    expect(parseJobText('▶ 회사 소개 둘러보기\n▶ 직무 인터뷰 살펴보기')).toEqual([ul('회사 소개 둘러보기', '직무 인터뷰 살펴보기')])
  })

  it('문장·항목·값이 붙은 줄은 소제목으로 올리지 않아요', () => {
    for (const line of ['우대사항은 아래와 같아요', '접수방법 : 사람인 입사지원', '서류전형', '기획', 'Figma', '정규직', '[전화번호 삭제]', '<https://example.com>']) {
      expect(parseJobText(`${line}\n다음 줄`), line).toEqual([p(`${line}\n다음 줄`)])
    }
    expect(parseJobText('- 우대사항')).toEqual([ul('우대사항')])
    expect(parseJobText('제출서류 : 이력서,\n포트폴리오\n제출서류')).toEqual([p('제출서류 : 이력서,\n포트폴리오'), h('제출서류')])
    expect(parseJobText('확인할 것,\n유의사항')).toEqual([p('확인할 것,\n유의사항')])
  })

  it('여러 글머리 기호를 목록으로 묶어요', () => {
    expect(parseJobText('• a\n·\u00a0b\nㆍc\n◦d\n▪️e\n-f\n* g\n∙ i\n○ j\n√ k\n➡️근무시간')).toEqual([ul('a', 'b', 'c', 'd', 'e', 'f', 'g', 'i', 'j', 'k', '근무시간')])
    expect(parseJobText('-3% 감소\n*계약직은 제외')).toEqual([p('-3% 감소\n*계약직은 제외')])
  })

  it('들여쓴 이어지는 줄은 앞 항목에 합쳐요', () => {
    expect(parseJobText('- 완성도 높은 화면 디자인\n  (UI/UX)이 가능하신 분\n- 다음')).toEqual([ul('완성도 높은 화면 디자인 (UI/UX)이 가능하신 분', '다음')])
    expect(parseJobText(' • 사내 카페\n\u3000 *계약직 제외')).toEqual([ul('사내 카페'), p('*계약직 제외')])
  })

  it('들여쓰지 않아도 끊긴 게 분명한 줄은 앞 항목에 합쳐요', () => {
    expect(parseJobText('ㆍ면허(의사, 간호사,\n임상병리사 등)를 보유하신 분')).toEqual([ul('면허(의사, 간호사, 임상병리사 등)를 보유하신 분')])
    expect(parseJobText('ㆍPM 분야에서\n3년 이상\nㆍ이해를\n바탕으로')).toEqual([ul('PM 분야에서 3년 이상', '이해를 바탕으로')])
    expect(parseJobText('- 서비스 기획 경험\n성장에 관심 있는 분')).toEqual([ul('서비스 기획 경험'), p('성장에 관심 있는 분')])
  })

  it('빈 줄로 벌어진 같은 목록은 하나로 모아요', () => {
    expect(parseJobText('- a\n\n\n- b\n\n문단\n\n- c')).toEqual([ul('a', 'b'), p('문단'), ul('c')])
  })

  it('지나친 공백과 구분선 줄은 정리해요', () => {
    expect(parseJobText('가\u00a0\u00a0\u00a0나\t다\n----------------\n.\n라')).toEqual([p('가 나 다'), p('라')])
  })

  it('글머리만 있는 줄은 다음 줄을 항목으로 삼아요', () => {
    expect(parseJobText('·\n여정을 개선해요\n·\n정책을 만들어요\n02')).toEqual([ul('여정을 개선해요', '정책을 만들어요'), p('02')])
    expect(parseJobText('합류\n→\n입사')).toEqual([p('합류\n→\n입사')])
  })

  it('번호 목록은 원문 번호를 지키고, 아래에 글머리 목록이 오면 작은 소제목이에요', () => {
    expect(parseJobText('1. 문제 정의\n• 핵심\n2. 설계\n• 출시')).toEqual([h3('1. 문제 정의'), ul('핵심'), h3('2. 설계'), ul('출시')])
    expect(parseJobText('3) 프로토타입\n4) 검증')).toEqual([{ t: 'ol', items: ['프로토타입', '검증'], start: 3 }])
    expect(parseJobText('1. a\n\n2. b\n1. c')).toEqual([ol('a', 'b'), ol('c')])
  })

  it('띄어 쓰지 않은 번호와 영문 머리도 알아봐요', () => {
    expect(parseJobText('2.실행과 조율\n3)결과')).toEqual([{ t: 'ol', items: ['실행과 조율', '결과'], start: 2 }])
    expect(parseJobText('3.5년 이상\n12.20까지')).toEqual([p('3.5년 이상\n12.20까지')])
    for (const line of ['ABOUT GBIKE', 'THE ROLE', 'WHAT YOU’LL DO', "WHO WE'RE LOOKING FOR", 'PREFERRED', 'HOW TO JOIN', 'WORKING CONDITIONS']) {
      expect(parseJobText(`${line}\n내용`), line).toEqual([h(line), p('내용')])
    }
    expect(parseJobText('FIGMA\nSQL')).toEqual([p('FIGMA\nSQL')])
  })

  it('겹치는 머리는 하나만 보여 줘요', () => {
    expect(parseJobText('[공고 소개]\n모집 부문\n모집분야\n내용')).toEqual([h('공고 소개'), h('모집분야'), p('내용')])
    expect(parseJobText('[주요 업무]\n\n주요업무\n- a')).toEqual([h('주요업무'), ul('a')])
  })

  it('글머리·꾸밈 기호 말고는 글자가 사라지지 않아요', () => {
    const src = '[소개]\n회사는 https://example.com 에 있어요\n■ 담당업무\n- 기획,\n운영\n\n·\n분석\n1. 하나\n● 끝'
    const out = parseJobText(src).map((b) => ('items' in b ? b.items.join('') : 'text' in b ? b.text : '')).join('')
    const bare = (s: string) => s.replace(/[\s[\]■·●-]|1\./g, '')
    expect(bare(out)).toBe(bare(src))
  })
})

describe('parseRawText — 소식 원문 나누기', () => {
  it('채용용 규칙을 적용하지 않아요', () => {
    expect(parseRawText('주요업무\n● a\n- b\n\n- c')).toEqual([p('주요업무\n● a'), ul('b'), ul('c')])
  })

  it('빈 줄 사이에 홀로 선 짧은 줄은 작은 소제목이에요', () => {
    expect(parseRawText('[이슈한입]\n- 요점\n성장세는 그대로, 소비 진단만 낮췄다\n\n본문이에요.\n\n김정관 장관 방미, 성과는?\n\n본문')).toEqual([
      h('이슈한입'), ul('요점'), h3('성장세는 그대로, 소비 진단만 낮췄다'), p('본문이에요.'), h3('김정관 장관 방미, 성과는?'), p('본문'),
    ])
  })

  it('문장·주소·메일·사진 설명·끝 줄은 소제목으로 올리지 않아요', () => {
    const lines = ['짧은 문장이에요.', '이어 쓰는 줄,', 'https://example.com/a', '오동현 기자(odong85@newsis.com)', '금융감독원 제공', 'ⓒ 연합뉴스', '[디지털투데이 기자] 짧은 설명', '--', '마지막 줄']
    expect(parseRawText(lines.join('\n\n'))).toEqual(lines.map(p))
    expect(parseRawText('혼자 선 줄\n\n[다음 머리]\n\n본문')).toEqual([p('혼자 선 줄'), h('다음 머리'), p('본문')])
  })

  it('바로 겹친 같은 머리는 하나만, 끊긴 번호 목록은 원문 번호를 지켜요', () => {
    expect(parseRawText('[간추린 뉴스]\n[간추린 뉴스]\n1. 체감 경기\n최고의 지표\n2. 물가 전망\n올해 물가')).toEqual([
      h('간추린 뉴스'), ol('체감 경기'), p('최고의 지표'), { t: 'ol', items: ['물가 전망'], start: 2 }, p('올해 물가'),
    ])
  })
})
