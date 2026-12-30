/** 일부를 읽지 못했을 때의 안내. 읽지 못한 것을 "없음"으로 보이지 않게 한다. */
export const DashboardPartialReadNotice = ({ children }: { children: string }) => (
  <p
    role="status"
    className="mt-4 rounded-md border border-danger-hairline bg-danger-soft px-3 py-2.5 text-body-sm text-danger-text"
  >
    {children} 잠시 후 새로고침해 주세요.
  </p>
);
