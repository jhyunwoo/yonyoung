"use client";

import { Bot } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ApiMcpConnection } from "@yonyoung/contracts/mcp";
import { Button } from "@/app/(dashboard)/_components/ui/button";
import { EmptyState } from "@/app/(dashboard)/_components/ui/empty-state";
import { useConfirm } from "@/app/(dashboard)/_components/ui/confirm-provider";
import { useToast } from "@/app/(dashboard)/_components/ui/toast-provider";
import {
  deleteMcpRegistrationAction,
  revokeMcpConnectionAction,
} from "@/features/dashboard/actions/mcp";

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium" }).format(new Date(value));

export default function McpConnectionsClient({
  initialConnections,
}: {
  initialConnections: ApiMcpConnection[];
}) {
  const [connections, setConnections] = useState(initialConnections);
  const [pendingClientId, setPendingClientId] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const confirm = useConfirm();
  const toast = useToast();
  const router = useRouter();

  if (connections.length === 0) {
    return (
      <EmptyState
        Icon={Bot}
        title="연결된 앱이 없습니다"
        description="Claude나 ChatGPT에서 연결하면 여기에 표시됩니다."
      />
    );
  }

  const removeConnection = (clientId: string) => {
    setConnections((current) => current.filter((item) => item.clientId !== clientId));
    // 회장 화면의 "등록된 앱" 카드도 같은 연결을 세므로 다시 읽는다.
    router.refresh();
  };

  const runExclusively = async (clientId: string, task: () => Promise<void>) => {
    if (pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPendingClientId(clientId);
    try {
      await task();
    } finally {
      pendingRef.current = false;
      setPendingClientId(null);
    }
  };

  const revoke = (connection: ApiMcpConnection) =>
    runExclusively(connection.clientId, async () => {
      const name = connection.clientName ?? connection.clientId;
      const confirmed = await confirm({
        title: `${name} 연결을 해제할까요?`,
        description:
          "해제하면 그 앱에서 연영 도구를 바로 쓸 수 없습니다. 다시 쓰려면 다시 연결해야 합니다.",
        confirmLabel: "연결 해제",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
      const result = await revokeMcpConnectionAction(connection.clientId);
      if (!result.ok) {
        toast({
          tone: "danger",
          title: "연결을 해제하지 못했습니다",
          description: result.errorMessage,
        });
        return;
      }
      removeConnection(connection.clientId);
      toast({ tone: "success", title: `${name} 연결을 해제했습니다` });
    });

  const deleteRegistration = (connection: ApiMcpConnection) =>
    runExclusively(connection.clientId, async () => {
      const name = connection.clientName ?? connection.clientId;
      const confirmed = await confirm({
        title: `${name} 앱을 삭제할까요?`,
        description:
          "연결을 해제하고 앱 등록까지 지웁니다. 지우면 Claude·ChatGPT에서 커넥터를 지우고 새로 추가해야 다시 쓸 수 있습니다.",
        confirmLabel: "앱 삭제",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
      const result = await deleteMcpRegistrationAction(connection.clientId);
      if (!result.ok) {
        toast({
          tone: "danger",
          title: "앱을 삭제하지 못했습니다",
          description: result.errorMessage,
        });
        return;
      }
      removeConnection(connection.clientId);
      toast(
        result.data.clientDeleted
          ? { tone: "success", title: `${name} 앱을 삭제했습니다` }
          : { tone: "info", title: "다른 부원도 쓰고 있어 내 연결만 해제했습니다" },
      );
    });

  return (
    <ul className="flex flex-col divide-y divide-hairline">
      {connections.map((connection) => (
        <li
          key={connection.clientId}
          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
        >
          <span className="min-w-0">
            <span className="block text-body-sm font-semibold text-ink wrap-anywhere">
              {connection.clientName ?? connection.clientId}
            </span>
            <span className="block text-caption text-ink-muted">
              연결 {formatDate(connection.connectedAt)} · 최근 갱신{" "}
              {formatDate(connection.updatedAt)}
            </span>
          </span>
          <span className="flex shrink-0 gap-1">
            <Button
              variant="danger-ghost"
              disabled={pendingClientId === connection.clientId}
              onClick={() => void revoke(connection)}
            >
              연결 해제
            </Button>
            <Button
              variant="danger-ghost"
              disabled={pendingClientId === connection.clientId}
              onClick={() => void deleteRegistration(connection)}
            >
              앱 삭제
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
