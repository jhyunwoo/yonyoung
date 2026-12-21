/**
 * 첫 페인트 전에 localStorage 의 테마를 `<html>` 에 적용해 플래시를 막는 인라인 스크립트.
 *
 * 예전에는 `public/theme-init.js` 를 `<Script strategy="beforeInteractive">` 로 받았는데,
 * head 의 동기 스크립트라 CSS 와 함께 첫 페인트를 막는 요청이 하나 더 있었다. 1KB 남짓이라
 * HTML 에 바로 넣는다. 공개·대시보드·전역 404 가 같은 스크립트를 쓰므로 두 그룹의 테마 설정이
 * 이어진다. CSP 는 이미 script-src 'unsafe-inline' 을 허용한다(next.config.ts).
 */
const THEME_INIT_SCRIPT = `(() => {
  try {
    const stored = localStorage.getItem("theme");
    const mode =
      stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const resolvedTheme = mode === "system" ? (systemDark ? "dark" : "light") : mode;
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.themeMode = mode;
  } catch {
    // ignore client storage errors
  }
})();`;

export function ThemeInitScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />;
}
