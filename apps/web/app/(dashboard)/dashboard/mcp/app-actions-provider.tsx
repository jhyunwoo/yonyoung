"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useState,
  useTransition,
  type ReactNode,
} from "react";

type McpAppActions = {
  /** 삭제·해제가 진행 중이거나 그 결과가 담긴 새 목록을 기다리는 중이다. */
  isBusy: boolean;
  /** action이 true를 돌려주면 목록을 서버에서 다시 읽는다. */
  run: (action: () => Promise<boolean>) => Promise<void>;
};

const McpAppActionsContext = createContext<McpAppActions | null>(null);

/**
 * "연결된 앱"과 "등록된 앱" 카드의 삭제·해제를 한 번에 하나씩만 돌린다.
 *
 * 한쪽에서 지우면 다른 쪽 목록과 부원 수도 바뀐다. 새 목록이 올 때까지 두 카드의 버튼을 함께
 * 막아, 이미 지운 앱을 다시 누르지 못하게 한다.
 */
export const McpAppActionsProvider = ({ children }: { children: ReactNode }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  const router = useRouter();

  const run = async (action: () => Promise<boolean>) => {
    setIsRunning(true);
    try {
      if (await action()) {
        startRefresh(() => router.refresh());
      }
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <McpAppActionsContext.Provider value={{ isBusy: isRunning || isRefreshing, run }}>
      {children}
    </McpAppActionsContext.Provider>
  );
};

export const useMcpAppActions = (): McpAppActions => {
  const actions = useContext(McpAppActionsContext);
  if (actions === null) {
    throw new Error("useMcpAppActions 는 McpAppActionsProvider 안에서만 쓸 수 있습니다.");
  }
  return actions;
};
