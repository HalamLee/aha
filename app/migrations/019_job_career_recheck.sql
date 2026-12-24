-- AHA-61: 경력무관(any)으로 들어 있던 공고 41건을 2026-12-24에 원문 링크를 다시 읽은 결과로 바로잡아요.
-- 잡코리아 요약 칸의 "경력무관"이 본문 자격요건("경력 3년 이상")과 달랐던 것처럼, 원문에 연차가 적힌 공고만 바꿔요.
-- 원문도 경력무관이거나 연차가 없는 공고는 그대로 두고, 신입 제외·연차 확인 불가는 check(상세확인)예요.
-- 그 뒤 관리자가 고친 값은 건드리지 않으려고 지금도 any인 것만 바꿔요.
update job as j set career = v.career
  from (values
    ('https://www.jobkorea.co.kr/Recruit/GI_Read/50437594', '3년↑'),
    ('https://www.jobkorea.co.kr/Recruit/GI_Read/50497311', '2년↑'),
    ('https://www.jobkorea.co.kr/Recruit/GI_Read/50389482', '2년↑'),
    ('https://www.jobkorea.co.kr/Recruit/GI_Read/50506883', '3년↑'),
    ('https://www.jobkorea.co.kr/Recruit/GI_Read/50551866', '신입~3년'),
    ('https://www.jobkorea.co.kr/Recruit/GI_Read/50561857', 'check'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55746839', '신입~3년'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55896868', '신입~3년'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55649804', 'check'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55848681', '3년↑'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55858981', '신입~3년'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55717177', '10~20년'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55586798', '1년↑'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55770133', 'check'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55771155', '2년↑'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55771418', '2년↑'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55783606', '2~7년'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55764135', '신입~3년'),
    ('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55835226', '신입~2년'),
    ('https://www.wanted.co.kr/wd/395883', '신입~4년')
  ) as v (url_key, career)
 where j.url_key = v.url_key and j.career = 'any';
