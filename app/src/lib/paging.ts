// 쪽 번호는 지금 쪽 앞뒤로 최대 5개만 보여요(게시판·채용·소식 공통)
export function pageWindow(page: number, pages: number) {
  const start = Math.max(1, Math.min(page - 2, pages - 4))
  return Array.from({ length: Math.min(5, pages) }, (_, i) => start + i)
}
