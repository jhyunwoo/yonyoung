/**
 * 글 몇 줄짜리 A4 한 장 PDF. 글꼴을 넣지 않고 PDF 가 기본으로 아는 한글 글꼴 이름만 적으므로
 * 읽는 쪽의 한글 글꼴로 보인다.
 */

const ENCODER = new TextEncoder();
const PAGE = { width: 595, height: 842, left: 64, right: 420, top: 770 };

/** UniKS-UCS2-H 는 글자 하나를 2바이트(UTF-16BE)로 읽는다. */
const toHex = (text) =>
  Array.from({ length: text.length }, (_, index) =>
    text.charCodeAt(index).toString(16).padStart(4, "0"),
  ).join("");

const drawText = (text, size, x, y) =>
  `BT /F1 ${size} Tf ${x} ${y} Td <${toHex(text)}> Tj ET`;

export const buildPdf = ({ title, lines }) => {
  const content = [
    drawText(title, 20, PAGE.left, PAGE.top),
    // 두 칸 이상 띄운 줄은 "항목 … 금액" 두 칸짜리 표로 그린다.
    ...lines.flatMap((line, index) =>
      line
        .split(/ {2,}/)
        .map((cell, column) =>
          drawText(
            cell,
            12,
            column === 0 ? PAGE.left : PAGE.right,
            PAGE.top - 48 - index * 24,
          ),
        ),
    ),
  ].join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type0 /BaseFont /HYGoThic-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [6 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYGoThic-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 7 0 R /DW 1000 /W [1 95 500] >>",
    "<< /Type /FontDescriptor /FontName /HYGoThic-Medium /Flags 6 /FontBBox [-6 -145 1003 880] /ItalicAngle 0 /Ascent 880 /Descent -145 /CapHeight 737 /StemV 58 >>",
  ];

  // 본문이 모두 ASCII 라 글자 수가 곧 바이트 위치다.
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return ENCODER.encode(pdf);
};
