import { describe, expect, it } from 'vitest';
import { isAiTitle } from '../../server/collect/aiTitle.js';
import { geeknewsCategory } from '../../server/collect/geeknews.js';

describe('AI 제목 판별', () => {
  it.each([
    'AI 시대의 기획자', 'ai로 일하기', '요즘 AI가 대세', 'LLM 서빙 비용', 'GPT-5 후기', 'ChatGPT 활용법', 'Claude Code 입문', 'Gemini 3 공개',
    'Codex CLI', 'GitHub Copilot 써 보기', 'OpenAI의 새 모델', 'Anthropic 발표', 'MCP 서버', 'RAG 파이프라인', '(AX) 전환', 'openai 소식',
    '인공지능 윤리', '생성형 서비스', '에이전트 설계', '프롬프트 작성법', '바이브 코딩 후기', '바이브코딩', '머신러닝 입문', '딥러닝 서비스', '파운데이션 모델 비교',
  ])('"%s"는 AI 글이다', (title) => {
    expect(isAiTitle(title)).toBe(true);
  });
  it.each([
    'FAIR 원칙', 'MAIN 화면', 'AIDS 연구', 'TRAIN 데이터', 'AI2 연구소', 'X-RAGE', 'MCPS', 'PAX 시스템', 'AXA 보험', 'GPT4',
    '모노레포 도입기', '웹훅과 폴링', '',
  ])('"%s"는 AI 글이 아니다', (title) => {
    expect(isAiTitle(title)).toBe(false);
  });
});

describe('GeekNews 분류', () => {
  it('AI 제목이면 ai, 아니면 dev', () => {
    expect(geeknewsCategory('Claude Code 사용 후기')).toBe('ai');
    expect(geeknewsCategory('SQLite 성능 튜닝')).toBe('dev');
  });
});
