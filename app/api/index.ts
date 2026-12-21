/**
 * Vercel의 입구. api/에는 이 파일만 둔다(파일 하나 = 서버 함수 하나). vercel.json이 /api/(.*)를 모두 여기로 보낸다.
 * VITE_APP_MODE가 live일 때만 실제 앱을 켠다. 데모(비움·demo)에서는 아무 설정도 읽지 않고 모든 요청에 JSON 404를 주고,
 * 실제 앱의 코드(Better Auth, DB)는 불러오지도 않는다. 로컬 서버(server/dev.ts)는 이 파일을 쓰지 않는다.
 */
import { Hono } from 'hono';
import { readAppMode } from '../server/env.js';
import { fail } from '../server/http.js';

/** 서버가 꺼진 데모 배포 */
function offApp(): Hono {
  const app = new Hono();
  app.use(async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.all('*', (c) => fail(c, 404, 'not_found', 'not found'));
  return app;
}

/** 비어 있으면 undefined. 오류 수집·알림 변수는 없어도 앱은 켠다(그 기능만 꺼진다). */
const optional = (name: string): string | undefined => process.env[name]?.trim() || undefined;

async function liveApp() {
  const [{ createApp }, { createPool }, { readEnv }, { slackSender, stageOf }, { jiraCreator }] = await Promise.all([
    import('../server/app.js'),
    import('../server/db.js'),
    import('../server/env.js'),
    import('../server/alerts.js'),
    import('../server/jira.js'),
  ]);
  // 하나라도 없거나 모양이 틀리면 이름만 알리고 멈춘다(값은 로그에 남지 않는다).
  const env = readEnv(['DATABASE_URL', 'APP_URL', 'BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']);
  const { DATABASE_URL, ...authEnv } = env;
  const appEnv = process.env.VITE_APP_ENV;
  const dsn = optional('SENTRY_DSN');
  const webhook = optional('SLACK_WEBHOOK_URL');
  // Jira CS 이슈 만들기는 접속 주소·이메일·토큰이 모두 있을 때만 켠다(없으면 그 기능만 꺼진다). 주소는 https만 받는다.
  const jiraBase = optional('JIRA_BASE_URL')?.replace(/\/+$/, '');
  const jiraEmail = optional('JIRA_EMAIL');
  const jiraToken = optional('JIRA_API_TOKEN');
  const jira =
    jiraBase?.startsWith('https://') && jiraEmail && jiraToken
      ? jiraCreator({ baseUrl: jiraBase, email: jiraEmail, token: jiraToken, projectKey: optional('JIRA_PROJECT_KEY') ?? 'AHA', boardId: optional('JIRA_BOARD_ID') })
      : undefined;
  // Sentry SDK는 DSN이 있을 때만 불러온다(docs/MONITORING.md).
  const monitor = dsn ? (await import('../server/sentry.js')).startSentry(dsn, appEnv) : undefined;
  return createApp({
    pool: createPool(DATABASE_URL),
    env: authEnv,
    cronSecret: process.env.CRON_SECRET,
    cronDeploymentOrigin: process.env.VERCEL_ENV === 'production' && process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}` : undefined,
    monitor,
    slack: webhook ? slackSender(webhook) : undefined,
    jira,
    stage: stageOf(appEnv),
    sentryHookSecret: optional('SENTRY_WEBHOOK_SECRET'),
    publishSecret: optional('GEEKNEWS_PUBLISH_SECRET'),
  });
}

export default readAppMode() === 'live' ? await liveApp() : offApp();
