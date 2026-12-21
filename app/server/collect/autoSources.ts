/** 공식 피드로 자동 수집하는 출처. 수집·운영 게시가 같은 값으로 글을 넣도록 한곳에 둔다. 자동 수집 글은 숨기기만 된다. */
export const AUTO_SOURCES = {
  geeknews: { platform: 'geeknews', category: 'dev', outlet: 'GeekNews' },
  yozm: { platform: 'yozm', category: 'pm', outlet: '요즘IT' },
} as const;
export type AutoSource = keyof typeof AUTO_SOURCES;
export const AUTO_PLATFORMS = Object.keys(AUTO_SOURCES) as AutoSource[];
