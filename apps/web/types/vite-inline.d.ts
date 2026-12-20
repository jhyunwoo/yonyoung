// Vite `?inline` 자산 import: 파일을 data URI 문자열로 번들에 넣는다(features/seo/server/og-card.tsx).
declare module "*?inline" {
  const dataUrl: string;
  export default dataUrl;
}
