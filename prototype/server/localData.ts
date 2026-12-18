/**
 * 로컬 서버(pnpm dev:server)가 쓰는 폴더(DB, 로그인 비밀 키). prototype/.local-data이고 git이 무시한다.
 * 서버 두 개가 같은 폴더를 열면 DB가 깨지므로, 켠 서버가 폴더에 이름표(server.lock)를 남긴다. (참고 구현 그대로, 이미지 폴더만 뺐다)
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** LOCAL_DATA_DIR로 바꿀 수 있다. 시험이 임시 폴더를 쓰려고 만든 길이다. */
export const localDataDir = (env: NodeJS.ProcessEnv = process.env): string =>
  resolve(env.LOCAL_DATA_DIR || '.local-data');

export const dbFolder = (dir: string): string => join(dir, 'db');
const LOCK = (dir: string): string => join(dir, 'server.lock');
const SECRET = (dir: string): string => join(dir, 'auth-secret');
/** 프로세스가 켜진 시각. 같은 번호를 다른 프로그램이 이어받아도 이 값은 다르다. */
function startedAt(pid: number): string | null {
  try {
    return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

/** 지금 이 폴더를 쓰고 있는 서버의 프로세스 번호. 없거나 이미 꺼졌으면 null */
export function lockHolder(dir: string): number | null {
  let text: string;
  try {
    text = readFileSync(LOCK(dir), 'utf8');
  } catch {
    return null;
  }
  const [pid = '', ...started] = text.split('\n');
  return startedAt(Number(pid)) === started.join('\n') ? Number(pid) : null;
}

/** 폴더를 만들고 이름표를 남긴다. 이미 켜진 서버가 있으면 던진다. 갑자기 꺼져 남은 이름표는 치운다. */
export function acquireLock(dir: string): () => void {
  mkdirSync(dir, { recursive: true });
  const mine = `${process.pid}\n${startedAt(process.pid) ?? ''}`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(LOCK(dir), mine, { flag: 'wx' });
      return () => {
        if (lockHolder(dir) === process.pid) rmSync(LOCK(dir), { force: true });
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const holder = lockHolder(dir);
      if (holder !== null) {
        throw new Error(`이 폴더(${dir})는 이미 다른 서버(프로세스 ${holder})가 쓰고 있어요. 그 서버를 끄고 다시 켜 주세요`);
      }
      rmSync(LOCK(dir), { force: true });
    }
  }
  throw new Error(`이 폴더(${dir})의 이름표를 잡지 못했어요. 잠시 뒤 다시 시도해 주세요`);
}

/** 로그인 비밀 키. 처음 한 번 만들어 폴더에 두므로 서버를 다시 켜도 로그인이 풀리지 않는다. */
export function readSecret(dir: string): string {
  mkdirSync(dir, { recursive: true });
  try {
    return readFileSync(SECRET(dir), 'utf8');
  } catch {
    const secret = randomBytes(32).toString('base64');
    writeFileSync(SECRET(dir), secret, { mode: 0o600, flag: 'wx' });
    return secret;
  }
}

/** pnpm dev:reset. 서버가 켜져 있으면 지우지 않고 던진다. 지우는 것은 이 폴더뿐이다. */
export function resetLocalData(dir: string): boolean {
  const holder = lockHolder(dir);
  if (holder !== null) throw new Error(`서버(프로세스 ${holder})가 켜져 있어요. 먼저 끄고 다시 실행해 주세요`);
  if (!existsSync(dir)) return false;
  rmSync(dir, { recursive: true, force: true });
  return true;
}
