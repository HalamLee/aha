/** 사용법: pnpm dev:reset  로컬 서버가 남긴 폴더(.local-data)만 지우고 처음부터 다시 시작하게 한다. 서버가 켜져 있으면 거절한다. */
import { localDataDir, resetLocalData } from '../server/localData.js';

try {
  const dir = localDataDir();
  console.log(resetLocalData(dir) ? `지웠어요: ${dir}` : `지울 것이 없어요: ${dir}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
