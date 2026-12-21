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
  /** 개발계 → 운영 GeekNews 게시 서명 키(GEEKNEWS_PUBLISH_SECRET). 없으면 게시 기능이 꺼진다. */
  publishSecret?: string;
  /** 테스트에서 바꿔 끼우는 외부 호출. 기본은 fetch */
  fetchImpl?: typeof fetch;
  stage: Stage;
}
