export type AdminWriteActionFailure = {
  ok: false;
  errorMessage: string;
  status: number;
  code: string;
  requestId: string | null;
};

export type AdminWriteActionResult<T> =
  | {
      ok: true;
      data: T;
    }
  | AdminWriteActionFailure;
