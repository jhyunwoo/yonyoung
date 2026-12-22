export type DemoSeedFile = {
  key: string;
  contentType: string;
  photo?: { id: number; width: number; height: number };
  body?: Uint8Array;
};

export declare const SIGNING_SECRET_MIN_LENGTH: number;

/** seed.sql 이 비우는 표. 비우는 순서대로다. */
export declare const CLEARED_TABLES: string[];

export declare const buildDemoSeed: (input: {
  now: number;
  siteOrigin: string;
  signingSecret: string;
}) => {
  statements: string[];
  files: DemoSeedFile[];
  rowCounts: Record<string, number>;
};
