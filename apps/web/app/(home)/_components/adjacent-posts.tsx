import Link from "next/link";

type AdjacentPostsProps = {
  /** 공개 목록과 같은 순서(최신이 앞)의 게시물 */
  posts: { id: string; title: string }[];
  currentId: string;
  /** 상세 주소의 앞부분 (예: `/archive/records`) */
  basePath: string;
  label: string;
};

/**
 * 상세 페이지 아래의 이전·다음 글 링크 — 서버 컴포넌트.
 *
 * 상세끼리 이어 주는 링크가 없으면 오래된 글은 목록에서만 닿는다. 2026-12 Search Console 에서
 * 오래된 활동 7건이 "발견됨 - 크롤링 안 됨"이었다(docs/search-visibility.md).
 */
export default function AdjacentPosts({
  posts,
  currentId,
  basePath,
  label,
}: AdjacentPostsProps) {
  const index = posts.findIndex((post) => post.id === currentId);
  if (index === -1) {
    return null;
  }

  const links = [
    { rel: "이전", post: posts[index + 1] },
    { rel: "다음", post: posts[index - 1] },
  ].flatMap(({ rel, post }) => (post ? [{ rel, post }] : []));
  if (links.length === 0) {
    return null;
  }

  return (
    <nav aria-label={label} className="mt-16 max-w-3xl md:mt-24">
      <ul className="m-0 list-none border-t border-(--surface-border) p-0">
        {links.map(({ rel, post }) => (
          <li key={post.id}>
            <Link
              href={`${basePath}/${post.id}`}
              className="group flex min-h-16 items-center gap-4 border-b border-(--surface-border) py-4 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--text-primary)"
            >
              <span className="shrink-0 text-sm font-medium text-(--text-muted)">
                {rel}
              </span>{" "}
              <span className="min-w-0 text-base font-medium wrap-anywhere text-(--text-primary) underline-offset-4 group-hover:underline">
                {post.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
