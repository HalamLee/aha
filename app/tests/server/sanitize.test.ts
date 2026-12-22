import { describe, expect, it } from 'vitest';
import { cleanBody } from '../../server/sanitize.js';

const table = (rows: number, cols: number) =>
  '<table><tbody>' + ('<tr>' + '<td>가</td>'.repeat(cols) + '</tr>').repeat(rows) + '</tbody></table>';

describe('게시글 표 정리', () => {
  it('표의 머리글·본문·셀 구조와 글자 수를 유지한다', () => {
    const html = '<table><thead><tr><th>이름</th></tr></thead><tbody><tr><td><strong>아하</strong></td></tr></tbody></table>';
    expect(cleanBody(html)).toEqual({ html, length: 4 });
  });

  it('표의 script 내용·이벤트·스타일·셀 병합 속성을 제거한다', () => {
    const raw = '<table onclick="x()"><tr><td style="color:red" colspan="2" rowspan="2"><script>alert(1)</script>표</td></tr></table>';
    expect(cleanBody(raw)).toEqual({ html: '<table><tr><td>표</td></tr></table>', length: 1 });
  });

  it('10행 6열은 허용하고 각각의 한도를 넘으면 본문을 거부한다', () => {
    expect(cleanBody(table(10, 6))).toEqual({ html: table(10, 6), length: 60 });
    expect(cleanBody('<p>본문</p>' + table(11, 6))).toEqual({ html: '', length: 0, tableError: 'table must be at most 10 rows and 6 columns' });
    expect(cleanBody('<p>본문</p>' + table(10, 7))).toEqual({ html: '', length: 0, tableError: 'table must be at most 10 rows and 6 columns' });
    expect(cleanBody(table(10, 6) + table(10, 6)).length).toBe(120);
  });

  it('브라우저가 행을 임의로 만들어야 하는 잘못된 표 구조를 거부한다', () => {
    expect(cleanBody('<table><tr><td>가<tbody><td>나</td></tbody></td></tr></table>')).toEqual({ html: '', length: 0, tableError: 'invalid table structure' });
  });
});

describe('표 경계 조건', () => {
  it('thead·tbody가 나뉘어도 전체 행을 세요', () => {
    const heads = '<thead>' + '<tr><th>가</th></tr>'.repeat(5) + '</thead>';
    const body = (rows: number) => '<tbody>' + '<tr><td>나</td></tr>'.repeat(rows) + '</tbody>';
    expect(cleanBody('<table>' + heads + body(5) + '</table>').length).toBe(10);
    expect(cleanBody('<table>' + heads + body(6) + '</table>').length).toBe(0);
    expect(cleanBody('<table>' + body(5) + body(6) + '</table>').length).toBe(0);
  });

  it('중첩 표를 거부한다', () => {
    const nested = '<table><tr><td>가' + table(1, 1) + '</td></tr></table>';
    expect(cleanBody(nested)).toEqual({ html: '', length: 0, tableError: 'nested tables are not allowed' });
  });

  it('svg·math·noscript에 섞인 공격 태그와 속성은 남지 않는다', () => {
    const raw = '<table><tr><td>안전<svg><script>alert(1)</script></svg><math><mtext><script>alert(2)</script></mtext></math><noscript><img src=x onerror=alert(3)></noscript></td></tr></table>';
    const { html } = cleanBody(raw);
    expect(html).toContain('안전');
    expect(html).not.toMatch(/svg|math|noscript|script|onerror|<img/i);
  });

  it.each([10000, 10001])('표 안 글자 수 %i자를 정확히 센다', (length) => {
    expect(cleanBody('<table><tr><td>' + '가'.repeat(length) + '</td></tr></table>').length).toBe(length);
  });
});

describe('콜아웃과 팔레트 정리', () => {
  it('콜아웃 안 목록·표와 허용 글자색·하이라이트 클래스를 보존한다', () => {
    const html = '<div class="callout callout-c-blue callout-i-info"><p><span class="rte-c-red rte-h-yellow">안내</span></p><ul><li>목록</li></ul><table><tr><td><span class="rte-c-blue">표</span></td></tr></table></div>';
    expect(cleanBody(html)).toEqual({ html, length: 5 });
  });

  it.each(['red', 'orange', 'yellow', 'green', 'blue', 'gray'])('팔레트 %s의 두 색 클래스와 조합을 보존한다', (color) => {
    const html = `<p><span class="rte-c-${color}"><span class="rte-h-${color}">가</span></span><span class="rte-c-${color} rte-h-${color}">나</span></p>`;
    expect(cleanBody(html)).toEqual({ html, length: 2 });
  });

  it.each([
    ['info', 'blue', 'info'], ['success', 'green', 'check'], ['warning', 'yellow', 'warning'], ['danger', 'red', 'danger'],
  ])('예전 콜아웃 %s 종류를 색·아이콘으로 바꾸고 내용만 남긴다', (kind, color, icon) => {
    const raw = `<div class="callout callout-${kind}" onclick="x()" style="color:red" data-test="1"><p>가</p></div>`;
    expect(cleanBody(raw)).toEqual({ html: `<div class="callout callout-c-${color} callout-i-${icon}"><p>가</p></div>`, length: 1 });
  });

  it('임의 클래스, 스타일, 이벤트 및 허용 목록 밖 태그는 제거하고 글자는 유지한다', () => {
    const raw = '<div class="callout callout-hack" onclick="x()"><p class="callout callout-info"><span style="color:red" class="x">가</span><span class="rte-c-purple">나</span><span class="rte-h-pink">다</span><span class="rte-c-red x">라</span><span class="rte-c-blue rte-c-green">마</span><span class="rte-c-gray" href="https://x.example" onclick="x()" style="color:red">바</span><script>악성</script></p></div>';
    expect(cleanBody(raw)).toEqual({ html: '<p>가나다라마<span class="rte-c-gray">바</span></p>', length: 6 });
  });

  it.each([
    ['<div class="callout callout-info"><div class="callout callout-warning"><p>가</p></div></div>', 'nested callouts are not allowed'],
    ['<table><tr><td><div class="callout callout-info"><p>가</p></div></td></tr></table>', 'callouts inside tables are not allowed'],
  ])('콜아웃 위치 규칙 위반을 이유와 함께 거부한다', (raw, calloutError) => {
    expect(cleanBody(raw)).toEqual({ html: '', length: 0, calloutError });
  });

  it('콜아웃과 색 태그는 10,000자 상한의 글자 수에 영향을 주지 않는다', () => {
    const html = '<div class="callout callout-c-blue callout-i-info"><p><span class="rte-c-red rte-h-yellow">' + '가'.repeat(10000) + '</span></p></div>';
    expect(cleanBody(html)).toEqual({ html, length: 10000 });
  });
});

describe('표 셀 크기 정리', () => {
  it('표 셀의 너비·높이를 정수 px로 보존하고 범위를 보정해요', () => {
    const raw = '<table><tr><th style="width: 120px; height: 60px">가</th><td style="width:9999px; height:1px">나</td><td style="width:1px; height:999px">다</td><td style="width: 120.6px; height: 60.4px">라</td></tr></table>';
    const html = '<table><tr><th style="width: 120px; height: 60px">가</th><td style="width: 600px; height: 32px">나</td><td style="width: 48px; height: 400px">다</td><td style="width: 121px; height: 60px">라</td></tr></table>';
    expect(cleanBody(raw)).toEqual({ html, length: 4 });
  });

  it.each([
    'background:url(javascript:alert(1))', 'width:calc(1px+1px)', 'width:100%', 'width:100px !important',
    'w/**/idth:100px', 'width:1/**/00px', '/*;width:100px;*/', 'width:100PX', 'Width:100px', 'position:fixed',
    'background:url("x;width:100px;y")', 'width:100px\\;height:100px', 'height:1em', 'width:expression(alert(1))',
  ])('위험하거나 허용되지 않는 선언 %s을 제거한다', (style) => {
    const raw = `<table><tr><td style='${style}'>가</td></tr></table>`;
    expect(cleanBody(raw)).toEqual({ html: '<table><tr><td>가</td></tr></table>', length: 1 });
  });

  it('다른 선언은 버리고 허용된 선언만 남겨요', () => {
    const raw = '<table style="width: 500px"><colgroup><col style="width: 500px"></colgroup><tr style="height: 100px"><td style=";;width:200px; position:fixed; height:100px; background:url(javascript:x); ;" colspan="2" rowspan="2" colwidth="100,200" width="99" height="50" onclick="x()">가</td></tr></table>';
    expect(cleanBody(raw)).toEqual({ html: '<table><tr><td style="width: 200px; height: 100px">가</td></tr></table>', length: 1 });
  });

  it('표 밖 요소에는 크기 스타일도 허용하지 않아요', () => {
    const raw = '<p style="width:100px"><span class="rte-c-red" style="height:100px">가</span><a href="https://x.example" style="width:100px">나</a></p><div class="callout callout-info" style="width:100px"><p>다</p></div>';
    expect(cleanBody(raw)).toEqual({ html: '<p><span class="rte-c-red">가</span><a href="https://x.example" target="_blank" rel="noopener noreferrer nofollow">나</a></p><div class="callout callout-c-blue callout-i-info"><p>다</p></div>', length: 3 });
  });

  it('크기 스타일이 있어도 10행·6열 한도를 검사해요', () => {
    const raw = '<table>' + '<tr><td style="width: 120px">가</td></tr>'.repeat(11) + '</table>';
    expect(cleanBody(raw)).toEqual({ html: '', length: 0, tableError: 'table must be at most 10 rows and 6 columns' });
    const tooWide = '<table><tr>' + '<td style="height:60px">가</td>'.repeat(7) + '</tr></table>';
    expect(cleanBody(tooWide)).toEqual({ html: '', length: 0, tableError: 'table must be at most 10 rows and 6 columns' });
  });
});

it('크기가 있는 중첩 표와 콜아웃 안 11행 표도 거부해요', () => {
  const nested = '<table><tr><td style="width:120px"><table><tr><td style="height:60px">가</td></tr></table></td></tr></table>';
  expect(cleanBody(nested)).toEqual({ html: '', length: 0, tableError: 'nested tables are not allowed' });
  const tooTall = '<div class="callout callout-info"><table><tbody>' + '<tr><td style="width:120px;height:60px">가</td></tr>'.repeat(11) + '</tbody></table></div>';
  expect(cleanBody(tooTall)).toEqual({ html: '', length: 0, tableError: 'table must be at most 10 rows and 6 columns' });
});

it.each([
  ['<div class="callout callout-info callout-i-pin"><div class="callout-c-red callout callout-danger callout-i-star"><p>가</p></div></div>', 'nested callouts are not allowed'],
  ['<table><tr><td style="width:120px"><div class="callout callout-success callout-c-blue callout-i-flag"><p>가</p></div></td></tr></table>', 'callouts inside tables are not allowed'],
])('커스텀 콜아웃도 위치 규칙을 우회할 수 없다', (raw, calloutError) => {
  expect(cleanBody(raw)).toEqual({ html: '', length: 0, calloutError });
});
