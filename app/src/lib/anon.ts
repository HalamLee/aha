/** 익명으로 쓰는 카테고리(AHA-76). 서버·화면·분석이 같은 목록을 써요. */
export const isAnonCategory = (category: unknown): boolean => category === 'anon' || category === 'ask'
