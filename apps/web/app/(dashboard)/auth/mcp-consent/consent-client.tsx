"use client";

import { useEffect, useState } from "react";
import { CORE_ROLE_LABELS, normalizeLegacyRole } from "@yonyoung/contracts/auth-roles";
import {
  apiMcpConsentContextSchema,
  type ApiMcpConsentContext,
} from "@yonyoung/contracts/mcp";
import { Alert } from "@/app/(dashboard)/_components/ui/alert";
import { Button } from "@/app/(dashboard)/_components/ui/button";
import { Card, CardBody, CardHeader } from "@/app/(dashboard)/_components/ui/card";
import { authClient } from "@/features/auth/client/auth-client";
import { groupToolsByCategory } from "@/features/dashboard/model/mcp-tool-groups";

/** 앱 이름은 등록한 쪽이 마음대로 정하므로, 돌아갈 주소가 이 목록 밖이면 경고한다. */
const KNOWN_REDIRECT_HOSTS = new Set([
  "claude.ai",
  "claude.com",
  "chatgpt.com",
  "chat.openai.com",
]);

/**
 * 두 번 클릭을 유도해 두 번째 클릭이 "허용"에 떨어지게 하는 공격을 줄이려고 잠깐 막는다. 이 화면을
 * 뒤쪽 창에 미리 띄워 둘 수도 있으므로, 창이 다시 포커스를 받거나 보이게 될 때마다 새로 센다.
 */
const ALLOW_DELAY_MS = 1000;

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; context: ApiMcpConsentContext };

const readConsentContext = async (): Promise<LoadState> => {
  let response: Response;
  try {
    response = await fetch(`/api/mcp/consent-context${window.location.search}`, {
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    return {
      status: "error",
      message: "연결 요청을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      (body as { error?: { message?: string } } | null)?.error?.message ??
      "연결 요청을 확인하지 못했습니다.";
    return { status: "error", message };
  }
  const parsed = apiMcpConsentContextSchema.safeParse(
    (body as { data?: unknown } | null)?.data,
  );
  return parsed.success
    ? { status: "ready", context: parsed.data }
    : { status: "error", message: "연결 요청 정보를 읽지 못했습니다." };
};

export default function McpConsentClient() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [submitting, setSubmitting] = useState<"accept" | "deny" | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [allowReady, setAllowReady] = useState(false);

  useEffect(() => {
    void readConsentContext().then(setState);
  }, []);

  useEffect(() => {
    if (state.status !== "ready") return;
    const startTimer = () => setTimeout(() => setAllowReady(true), ALLOW_DELAY_MS);
    let timer = startTimer();
    const restart = () => {
      clearTimeout(timer);
      setAllowReady(false);
      timer = startTimer();
    };
    const restartWhenVisible = () => {
      if (document.visibilityState === "visible") restart();
    };
    window.addEventListener("focus", restart);
    document.addEventListener("visibilitychange", restartWhenVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", restart);
      document.removeEventListener("visibilitychange", restartWhenVisible);
    };
  }, [state.status]);

  const submit = async (accept: boolean) => {
    setSubmitting(accept ? "accept" : "deny");
    setSubmitError(null);
    const fallbackMessage = "처리하지 못했습니다. 다시 시도해 주세요.";
    try {
      const result = await authClient.oauth2.consent({ accept });
      const url = (result.data as { url?: string } | null)?.url;
      if (url) {
        window.location.assign(url);
        return;
      }
      setSubmitError(result.error?.message ?? fallbackMessage);
    } catch {
      setSubmitError(fallbackMessage);
    }
    setSubmitting(null);
  };

  if (state.status === "loading") {
    return (
      <p className="p-6 text-body-sm text-ink-muted">연결 요청을 확인하고 있습니다…</p>
    );
  }
  if (state.status === "error") {
    return (
      <div className="mx-auto max-w-lg p-6">
        <Alert tone="danger" title="연결할 수 없습니다">
          {state.message}
        </Alert>
      </div>
    );
  }

  const { client, overview, redirectHost } = state.context;
  const role = normalizeLegacyRole(overview.role);
  const clientName = client.name ?? client.clientId;
  const isPending = role === "unverified";
  const isKnownHost = redirectHost !== null && KNOWN_REDIRECT_HOSTS.has(redirectHost);

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 p-6">
      <h1 className="text-h3 text-ink">{clientName} 연결</h1>
      {redirectHost ? (
        <p className="break-all text-body font-semibold text-ink">
          허용하면 {redirectHost}(으)로 돌아갑니다.
        </p>
      ) : null}
      <Alert tone="warning">
        방금 직접 연결을 시작한 경우에만 허용하세요. 링크를 받아서 왔다면 거절하세요.
      </Alert>
      {isKnownHost ? null : (
        <Alert tone="warning">
          Claude나 ChatGPT가 아닌 주소입니다. 직접 연결을 시작한 게 아니라면 거절하세요.
        </Alert>
      )}
      <p className="text-body-sm text-ink-muted">
        {clientName}이(가) {CORE_ROLE_LABELS[role]} 권한으로 연영 대시보드에 접근하려고
        합니다. 허용하면 대화 중에 아래 작업을 할 수 있습니다. 연결은 대시보드의 &lsquo;AI
        연결&rsquo;에서 언제든 해제할 수 있습니다.
      </p>

      {isPending ? (
        <Alert tone="warning" title="관리자 승인 대기 중">
          가입 승인이 끝나면 연결할 수 있습니다. 운영진에게 승인을 요청해 주세요.
        </Alert>
      ) : (
        <Card>
          <CardHeader
            title={`쓸 수 있는 작업 ${overview.tools.length}개`}
            headingLevel={2}
          />
          <CardBody>
            <ul className="flex flex-col gap-3">
              {groupToolsByCategory(overview.tools).map((group) => (
                <li key={group.category}>
                  <p className="text-caption font-semibold text-ink">{group.label}</p>
                  <p className="text-caption text-ink-muted">
                    {group.tools.map((tool) => tool.title).join(", ")}
                  </p>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      {submitError ? <Alert tone="danger">{submitError}</Alert> : null}

      <div className="flex gap-2">
        <Button
          variant="primary"
          disabled={isPending || !allowReady || submitting !== null}
          onClick={() => void submit(true)}
        >
          {submitting === "accept" ? "연결하는 중…" : "허용"}
        </Button>
        <Button
          variant="secondary"
          disabled={submitting !== null}
          onClick={() => void submit(false)}
        >
          거절
        </Button>
      </div>
    </main>
  );
}
