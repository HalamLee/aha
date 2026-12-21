/** AI 글로 볼 제목 말. GeekNews·요즘IT 분류가 같이 쓴다. 영문·숫자 말은 앞뒤가 영문·숫자가 아닐 때만(예: "FAIR"의 AI는 제외), 대소문자는 가리지 않는다. */
export const AI_TITLE = new RegExp(
  '(?<![A-Za-z0-9])(?:AI|LLM|GPT|ChatGPT|Claude|Gemini|Codex|Copilot|OpenAI|Anthropic|MCP|RAG|AX)(?![A-Za-z0-9])' +
    '|인공지능|생성형|에이전트|프롬프트|바이브\\s*코딩|머신러닝|딥러닝|파운데이션\\s*모델',
  'i',
);

export const isAiTitle = (title: string): boolean => AI_TITLE.test(title);
