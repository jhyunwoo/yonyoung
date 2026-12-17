import Link from "next/link";
import {
  buttonOutlineClass,
  buttonPrimaryClass,
  eyebrowClass,
  pageTitleClass,
} from "@/app/(home)/_components/public-ui";

export default function HomeNotFoundPage() {
  return (
    <section
      className="public-container pt-16 pb-20 md:pt-24 md:pb-28"
      data-testid="home-not-found-page"
    >
      <div className="max-w-3xl">
        <p className={eyebrowClass}>404 Not Found</p>
        <h1 className={`mt-4 ${pageTitleClass}`}>찾으시는 페이지가 없습니다.</h1>
        <p className="mt-5 text-base text-(--text-muted)">
          주소가 잘못 입력되었거나, 페이지가 이동 또는 삭제되었을 수 있습니다.
        </p>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link href="/" className={buttonPrimaryClass}>
            홈으로 이동
          </Link>
          <Link href="/archive/records" className={buttonOutlineClass}>
            아카이브 보기
          </Link>
        </div>
      </div>
    </section>
  );
}
