import Link from "next/link";
import {
  buttonOutlineClass,
  buttonPrimaryClass,
  eyebrowClass,
} from "@/app/(home)/_components/public-ui";

export default function HomeForbiddenPage() {
  return (
    <section
      className="public-container pt-16 pb-20 md:pt-24 md:pb-28"
      data-testid="home-forbidden-page"
    >
      <div className="max-w-3xl">
        <p className={eyebrowClass}>403 Forbidden</p>
        <h1 className="mt-4 text-[2.25rem] leading-[1.15] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[3.25rem]">
          이 페이지에 접근할 수 없습니다.
        </h1>
        <p className="mt-5 text-base leading-[1.75] text-(--text-muted)">
          요청하신 페이지는 현재 계정 권한으로 접근할 수 없습니다. 권한이 필요하다면
          운영진에게 문의해 주세요.
        </p>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link href="/" className={buttonPrimaryClass}>
            홈으로 이동
          </Link>
          <Link href="/auth/sign-in" className={buttonOutlineClass}>
            로그인 페이지
          </Link>
        </div>
      </div>
    </section>
  );
}
