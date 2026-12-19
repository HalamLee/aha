/** load/ 함수들이 함께 쓰는 모양. 조회는 pool이나 트랜잭션의 client 어느 쪽으로도 한다. */
import type { Pool, PoolClient } from 'pg';
import type { Viewer } from '../http.js';

export type Queryable = Pick<Pool | PoolClient, 'query'>;
/** 보는 사람. 로그인하지 않았으면 null(4.3절 표의 "비로그인") */
export type Seer = Viewer | null;
