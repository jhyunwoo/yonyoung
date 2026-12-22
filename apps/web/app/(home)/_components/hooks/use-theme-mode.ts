"use client";

import { useEffect, useState } from "react";
import {
  applyThemeToDocument,
  readResolvedThemeFromDataset,
  readStoredThemeMode,
  readSystemPrefersDark,
  resolveTheme,
  storeThemeMode,
  type ThemeMode,
} from "@/features/public/client/theme-mode";

/**
 * 테마 모드 상태와 `<html>` 동기화를 담당한다.
 *
 * 서버 렌더 시점에는 저장된 값을 알 수 없으므로 "system"으로 시작하고, 마운트 후
 * 실제 값으로 맞춘다. 깜빡임은 `app/_components/theme-init-script.tsx`가 hydration 전에 같은 값을
 * 적용해 두는 것으로 막는다 — 그래서 여기서는 dataset에 이미 확정된 테마가 있으면
 * 그것을 우선한다.
 */
export const useThemeMode = () => {
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");

  useEffect(() => {
    // localStorage와 matchMedia, theme-init이 써 둔 <html> dataset 은 모두
    // 서버에서 볼 수 없는 외부 시스템이다. 마운트 후 한 번 읽어 React 상태와 맞춘다.
    const initialMode = readStoredThemeMode();
    const datasetTheme = readResolvedThemeFromDataset();

    // eslint-disable-next-line react-hooks/set-state-in-effect -- 외부 시스템(DOM/스토리지)에서 초기값을 읽어 오는 동기화다.
    setThemeMode(initialMode);

    applyThemeToDocument({
      resolvedTheme: datasetTheme ?? resolveTheme(initialMode, readSystemPrefersDark()),
      mode: initialMode,
    });
  }, []);

  // 시스템 설정을 따르는 동안에만 OS 테마 변경을 문서에 반영한다.
  useEffect(() => {
    if (themeMode !== "system") {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemThemeChange = () => {
      applyThemeToDocument({
        resolvedTheme: resolveTheme("system", mediaQuery.matches),
      });
    };

    mediaQuery.addEventListener("change", onSystemThemeChange);
    return () => mediaQuery.removeEventListener("change", onSystemThemeChange);
  }, [themeMode]);

  const changeThemeMode = (nextMode: ThemeMode) => {
    setThemeMode(nextMode);
    applyThemeToDocument({
      resolvedTheme: resolveTheme(nextMode, readSystemPrefersDark()),
      mode: nextMode,
    });
    storeThemeMode(nextMode);
  };

  return {
    themeMode,
    changeThemeMode,
  };
};
