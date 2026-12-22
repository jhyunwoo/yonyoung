"use client";

import { Bot } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ApiMcpClient } from "@yonyoung/contracts/mcp";
import { Button } from "@/app/(dashboard)/_components/ui/button";
import { EmptyState } from "@/app/(dashboard)/_components/ui/empty-state";
import { useConfirm } from "@/app/(dashboard)/_components/ui/confirm-provider";
import { useToast } from "@/app/(dashboard)/_components/ui/toast-provider";
import { deleteMcpClientAction } from "@/features/dashboard/actions/mcp";
import { formatKoreanDate } from "@/shared/utils/date-formatters";

const formatDate = (value: string) => formatKoreanDate(Date.parse(value));

const RECONNECT_NOTICE =
  "지우면 Claude·ChatGPT에서 커넥터를 지우고 새로 추가해야 다시 쓸 수 있습니다.";

export default function McpRegisteredClientsClient({
  initialClients,
}: {
  initialClients: ApiMcpClient[];
}) {
  const [clients, setClients] = useState(initialClients);
  const [pendingClientId, setPendingClientId] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const confirm = useConfirm();
  const toast = useToast();
  const router = useRouter();

  if (clients.length === 0) {
    return (
      <EmptyState
        Icon={Bot}
        title="등록된 앱이 없습니다"
        description="Claude나 ChatGPT에서 커넥터를 추가하면 여기에 표시됩니다."
      />
    );
  }

  const remove = async (client: ApiMcpClient) => {
    if (pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPendingClientId(client.clientId);
    try {
      const name = client.clientName ?? client.clientId;
      const confirmed = await confirm({
        title: `${name} 등록을 삭제할까요?`,
        description:
          client.connectedUserCount > 0
            ? `이 앱을 연결한 부원 ${client.connectedUserCount}명의 연결이 모두 끊깁니다. ${RECONNECT_NOTICE}`
            : RECONNECT_NOTICE,
        confirmLabel: "삭제",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
      const result = await deleteMcpClientAction(client.clientId);
      if (!result.ok) {
        toast({
          tone: "danger",
          title: "등록을 삭제하지 못했습니다",
          description: result.errorMessage,
        });
        return;
      }
      setClients((current) =>
        current.filter((item) => item.clientId !== client.clientId),
      );
      // 회장 자신이 연결한 앱이면 "연결된 앱" 카드에서도 사라져야 하므로 다시 읽는다.
      router.refresh();
      toast({ tone: "success", title: `${name} 등록을 삭제했습니다` });
    } finally {
      pendingRef.current = false;
      setPendingClientId(null);
    }
  };

  return (
    <ul className="flex flex-col divide-y divide-hairline">
      {clients.map((client) => (
        <li
          key={client.clientId}
          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
        >
          <span className="min-w-0 wrap-anywhere">
            <span className="block text-body-sm font-semibold text-ink">
              {client.clientName ?? client.clientId}
            </span>
            <span className="block text-caption text-ink-secondary">
              돌아갈 주소 {client.redirectHosts.join(", ") || "확인할 수 없음"}
            </span>
            <span className="block text-caption text-ink-muted">
              등록 {client.createdAt ? formatDate(client.createdAt) : "알 수 없음"} ·
              연결된 부원 {client.connectedUserCount}명 ·{" "}
              {client.lastUsedAt
                ? `마지막 사용 ${formatDate(client.lastUsedAt)}`
                : "사용한 적 없음"}
            </span>
          </span>
          <span className="shrink-0">
            <Button
              variant="danger-ghost"
              disabled={pendingClientId === client.clientId}
              onClick={() => void remove(client)}
            >
              삭제
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
