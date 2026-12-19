export class MissingStorageConfigError extends Error {
  readonly missingKeys: string[];

  constructor(missingKeys: string[]) {
    super(`필수 스토리지 설정이 누락되었습니다: ${missingKeys.join(", ")}`);
    this.name = "MissingStorageConfigError";
    this.missingKeys = missingKeys;
  }
}
