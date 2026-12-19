/** 서버가 쓰는 환경 변수. 오류에는 이름만 적고 값은 적지 않는다(참고 구현 env.ts에서 메일·초대 변수를 뺐다). */

const isFilled = (value: string): boolean => value.trim() !== '';

const isPostgresUrl = (value: string): boolean =>
  URL.canParse(value) && /^postgres(ql)?:$/.test(new URL(value).protocol);

/** 브라우저가 보내는 Origin과 글자 그대로 비교하므로 끝의 /나 대문자도 받지 않는다. */
const isAppUrl = (value: string): boolean => {
  if (!URL.canParse(value)) return false;
  const { origin, protocol, hostname } = new URL(value);
  return value === origin && (protocol === 'https:' || hostname === 'localhost');
};

const CHECKS = {
  DATABASE_URL: isPostgresUrl,
  /** 마이그레이션용. 연결을 나눠 쓰는 중간 서버(pooler)를 거치지 않는 주소 */
  DATABASE_URL_UNPOOLED: isPostgresUrl,
  APP_URL: isAppUrl,
  BETTER_AUTH_SECRET: (value: string) => value.trim().length >= 32,
  GOOGLE_CLIENT_ID: isFilled,
  GOOGLE_CLIENT_SECRET: isFilled,
};

export type EnvName = keyof typeof CHECKS;

/** 값을 넣었는데도 틀렸다고 나올 때 이름만으로는 까닭을 알기 어려운 것 */
const HINTS: Partial<Record<EnvName, string>> = {
  APP_URL: '(https, 끝에 / 없이)',
  BETTER_AUTH_SECRET: '(앞뒤 공백을 빼고 32자 이상)',
};

/** 고른 변수를 읽는다. 하나라도 없거나 모양이 틀리면 틀린 이름을 모두 알리고 멈춘다. */
export function readEnv<K extends EnvName>(
  names: readonly K[],
  source: NodeJS.ProcessEnv = process.env,
): Record<K, string> {
  const wrong = names.filter((name) => !CHECKS[name](source[name] ?? ''));
  if (wrong.length) {
    throw new Error(`환경 변수가 없거나 형식이 올바르지 않습니다: ${wrong.map((name) => name + (HINTS[name] ?? '')).join(', ')}`);
  }
  return Object.fromEntries(names.map((name) => [name, source[name]])) as Record<K, string>;
}

/**
 * 빌드 스위치(LIVE-PLAN 1절). live일 때만 실제 서버이고, 비었거나 demo면 서버는 아무 설정도 읽지 않는 404 앱이다.
 * 모르는 값이면 오타가 조용히 데모가 되지 않게 멈춘다.
 */
export type AppMode = 'demo' | 'live';
export function readAppMode(source: NodeJS.ProcessEnv = process.env): AppMode {
  const value = source.VITE_APP_MODE?.trim() ?? '';
  if (value === '' || value === 'demo') return 'demo';
  if (value === 'live') return 'live';
  throw new Error('환경 변수 VITE_APP_MODE는 비우거나 demo 또는 live만 쓸 수 있습니다');
}
