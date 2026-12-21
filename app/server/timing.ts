/** 요청이 단계마다 얼마나 걸렸는지 잰다. 느린 요청의 원인을 좁히는 데 쓴다(docs/MONITORING.md). 값은 걸린 시간(ms)뿐이다. */

export interface Timing {
  /** 지난 표시(없으면 시작)부터 지금까지를 name 단계로 적는다. 같은 이름은 더해진다. */
  mark(name: string): void;
  steps(): Record<string, number>;
  totalMs(): number;
}

const round = (ms: number): number => Math.round(ms * 10) / 10;

export function startTiming(now: () => number = () => performance.now()): Timing {
  const begin = now();
  let last = begin;
  const steps: Record<string, number> = {};
  return {
    mark(name) {
      const at = now();
      steps[name] = round((steps[name] ?? 0) + (at - last));
      last = at;
    },
    steps: () => ({ ...steps }),
    totalMs: () => round(now() - begin),
  };
}

/** 브라우저 개발자 도구(Network > Timing)에서 단계별 시간을 볼 수 있게 하는 응답 머리글 */
export const serverTiming = (steps: Record<string, number>, totalMs: number): string =>
  [...Object.entries(steps), ['total', totalMs] as const].map(([name, ms]) => `${name};dur=${ms}`).join(', ');
