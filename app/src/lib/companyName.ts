// 회사 로고가 없을 때 보여 줄 첫 글자. "(주)"·"㈜"·"주식회사" 같은 법인 표기는 건너뛰어요(SPEC JOB-01).
const LEGAL = /[(（]\s*[주유재사]\s*[)）]|[㈜㈲]|주식회사|유한책임회사|유한회사|재단법인|사단법인/g

export function companyInitial(name: string): string {
  return name.replace(LEGAL, '').match(/[\p{L}\p{N}]/u)?.[0] ?? [...name][0] ?? '·'
}
