// 캡처할 화면 목록을 여기서 모아요. 화면 하나는 { file, title, who, path, before?, after?, width? }예요.
import homeAuth from './home-auth.mjs'
import board from './board.mjs'
import profileMembers from './profile-members.mjs'
import jobsNews from './jobs-news.mjs'
import mypageAdminEtc from './mypage-admin-etc.mjs'
import common from './common.mjs'

export const SCREENS = [...homeAuth, ...board, ...profileMembers, ...jobsNews, ...mypageAdminEtc, ...common]

const dup = SCREENS.map((s) => s.file).filter((f, i, all) => all.indexOf(f) !== i)
if (dup.length) throw new Error('화면 파일 이름이 겹쳐요: ' + dup.join(', '))
