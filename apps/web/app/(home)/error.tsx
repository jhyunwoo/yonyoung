"use client";

import { captureBrowserException } from "@/lib/observability/sentry-client";
import { reportClientError } from "@/lib/observability/report-client-error";
import { useEffect } from "react";
import { buttonPrimaryClass, eyebrowClass } from "@/app/(home)/_components/public-ui";

type HomeErrorPageProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function HomeErrorPage({ error, reset }: HomeErrorPageProps) {
  useEffect(() => {
    void captureBrowserException(error);
    reportClientError(error);
  }, [error]);

  return (
    <section
      className="public-container pt-16 pb-20 md:pt-24 md:pb-28"
      data-testid="home-error-page"
    >
      <div className="max-w-3xl">
        <p className={eyebrowClass}>Error</p>
        <h1 className="mt-4 text-[2.25rem] leading-[1.15] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[3.25rem]">
          페이지를 불러오는 중 오류가 발생했습니다.
        </h1>
        <p className="mt-5 text-base leading-[1.75] text-(--text-muted)">
          잠시 후 다시 시도해 주세요. 문제가 반복되면 운영진에게 문의해 주세요.
        </p>
        <button
          type="button"
          data-testid="home-error-reset"
          onClick={reset}
          className={`mt-10 ${buttonPrimaryClass}`}
        >
          다시 시도
        </button>
      </div>
    </section>
  );
}
