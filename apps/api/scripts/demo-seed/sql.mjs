const ENCODER = new TextEncoder();
/** D1 은 한 문장이 100KB 를 넘으면 거절한다. 여유를 두고 나눈다. */
const MAX_STATEMENT_BYTES = 60_000;

const toLiteral = (value) => {
  if (value === null) {
    return "NULL";
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new Error(`정수가 아닌 값은 넣지 않는다: ${value}`);
    }
    return String(value);
  }
  if (typeof value === "string") {
    return `'${value.replaceAll("'", "''")}'`;
  }
  throw new Error(`SQL 로 옮길 수 없는 값: ${String(value)}`);
};

/** 같은 열을 가진 행들을 크기 제한 안에서 여러 INSERT 로 나눈다. */
export const buildInserts = (table, rows) => {
  if (rows.length === 0) {
    return [];
  }

  const columns = Object.keys(rows[0]);
  const head = `INSERT INTO \`${table}\` (${columns
    .map((column) => `\`${column}\``)
    .join(", ")}) VALUES\n`;
  const statements = [];
  let values = [];
  let bytes = 0;
  const flush = () => {
    if (values.length > 0) {
      statements.push(`${head}${values.join(",\n")};`);
    }
    values = [];
    bytes = 0;
  };

  for (const row of rows) {
    const value = `(${columns
      .map((column) => {
        if (row[column] === undefined) {
          throw new Error(`${table}.${column} 값이 없다.`);
        }
        return toLiteral(row[column]);
      })
      .join(", ")})`;
    const size = ENCODER.encode(value).length;
    if (bytes + size > MAX_STATEMENT_BYTES) {
      flush();
    }
    values.push(value);
    bytes += size;
  }
  flush();
  return statements;
};
