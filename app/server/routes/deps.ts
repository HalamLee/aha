/** 주소 파일(routes/*.ts)이 받는 것. app.ts가 한 번 만들어 모두에게 준다. */
import type { Pool } from 'pg';
import type { SlackSend, Stage } from '../alerts.js';
import type { Auth } from '../auth.js';
import type { JiraCreate } from '../jira.js';

export interface RouteDeps {
  pool: Pool;
  auth: Auth;
  appUrl: string;
  /** Slack 알림. 웹훅 주소가 없으면 undefined라 보내지 않는다. */
  slack?: SlackSend;
  /** Jira CS 이슈 만들기. 접속 설정이 없으면 undefined라 만들지 않는다. */
  jira?: JiraCreate;
  stage: Stage;
}
