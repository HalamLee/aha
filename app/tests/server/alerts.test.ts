import { expect, it } from 'vitest';
import { htmlToText } from '../../server/alerts.js';

it.each([
  '<table><tr><th>이름</th><th>과정</th></tr><tr><td>아하</td><td>개발</td></tr></table>',
  '<table><tbody><tr><th><p>이름</p></th><th><p>과정</p></th></tr><tr><td><p>아하</p></td><td><p>개발</p></td></tr></tbody></table>',
])('알림 본문에 표의 행과 열을 구분한다', (html) => {
  expect(htmlToText('<p>앞글</p>' + html + '<p>뒷글</p>')).toBe('앞글\n이름 | 과정\n아하 | 개발\n뒷글');
});

it('콜아웃과 색 태그의 글자를 남기고 콜아웃 앞뒤를 줄바꿈으로 구분한다', () => {
  const html = '<p>앞</p><div class="callout callout-warning"><p><span class="rte-c-red rte-h-yellow">주의</span></p><table><tr><td>가</td><td>나</td></tr></table></div><p>뒤</p>';
  expect(htmlToText(html)).toBe('앞\n\n주의\n가 | 나\n\n뒤');
});

it('크기를 지정한 표도 알림에서 행과 열 구분을 유지한다', () => {
  const html = '<table><tr><th style="width: 120px"><p>이름</p></th><th style="height: 60px"><p>과정</p></th></tr><tr><td style="width: 120px"><p>아하</p></td><td><p>개발</p></td></tr></table>';
  expect(htmlToText(html)).toBe('이름 | 과정\n아하 | 개발');
});

it('커스텀 콜아웃도 알림에서 글자와 앞뒤 줄바꿈만 유지한다', () => {
  expect(htmlToText('<p>앞</p><div class="callout callout-c-red callout-i-star"><p>안내</p></div><p>뒤</p>')).toBe('앞\n\n안내\n\n뒤');
});
