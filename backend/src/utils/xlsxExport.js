import archiver from "archiver";
import { PassThrough } from "node:stream";

/**
 * Strict ECMA-376 OpenXML (.xlsx) workbook generator built on top of `archiver`
 * (already a project dependency). Compatible with Microsoft Excel, WPS
 * Spreadsheets, LibreOffice Calc, Google Sheets, and Apple Numbers:
 *   - Uses lowercase `<workbook>` root element and full `styles.xml` schema
 *     (including `<cellStyles>` Normal style and OOXML child element ordering)
 *   - Includes `<dimension>`, `<sheetViews>`, and `<sheetFormatPr>`
 *   - Uses `t="inlineStr"` for text (prevents formula injection & preserves
 *     leading zeros on phone numbers like 017...) and `t="n"` for numbers
 */

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function escapeXml(value) {
  return String(value)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colIndexToLetter(index) {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(name) {
  // Excel/WPS sheet names: max 31 chars, cannot contain : \ / ? * [ ]
  const cleaned = String(name || "Sheet1")
    .replace(/[:\\/?*\[\]]/g, " ")
    .trim();
  return (cleaned || "Sheet1").slice(0, 31);
}

function buildContentTypesXml() {
  return (
    XML_HEADER +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
    `</Types>`
  );
}

function buildRootRelsXml() {
  return (
    XML_HEADER +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
    `</Relationships>`
  );
}

function buildCorePropsXml() {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  return (
    XML_HEADER +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" ` +
    `xmlns:dcterms="http://purl.org/dc/terms/" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:creator>HSEA 2026 Admin</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
    `</cp:coreProperties>`
  );
}

function buildAppPropsXml() {
  return (
    XML_HEADER +
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
    `<Application>HSEA 2026</Application>` +
    `</Properties>`
  );
}

function buildWorkbookXml(sheetName) {
  return (
    XML_HEADER +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000"/></bookViews>` +
    `<sheets><sheet name="${escapeXml(sanitizeSheetName(sheetName))}" sheetId="1" state="visible" r:id="rId1"/></sheets>` +
    `<calcPr calcId="124519" fullCalcOnLoad="1"/>` +
    `</workbook>`
  );
}

function buildWorkbookRelsXml() {
  return (
    XML_HEADER +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`
  );
}

function buildStylesXml() {
  // Element ordering strictly follows ECMA-376 CT_Stylesheet & CT_Font/CT_Border:
  // border[0] MUST be empty default border; font[0] default body, font[1] bold white header.
  return (
    XML_HEADER +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF0F1F3D"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="3">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFD1D5DB"/></left><right style="thin"><color rgb="FFD1D5DB"/></right><top style="thin"><color rgb="FFD1D5DB"/></top><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FF0F1F3D"/></left><right style="thin"><color rgb="FF0F1F3D"/></right><top style="thin"><color rgb="FF0F1F3D"/></top><bottom style="thin"><color rgb="FF0F1F3D"/></bottom><diagonal/></border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="3">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `<dxfs count="0"/>` +
    `<tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/>` +
    `</styleSheet>`
  );
}

function buildCellXml(cellRef, value, styleIndex = 1) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${cellRef}" s="${styleIndex}" t="n"><v>${value}</v></c>`;
  }
  const text = value === null || value === undefined ? "" : String(value);
  return `<c r="${cellRef}" s="${styleIndex}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

export function buildWorksheetXml(columns, rows) {
  const colCount = Math.max(1, columns.length);
  const rowCount = 1 + rows.length;
  const lastCol = colIndexToLetter(colCount - 1);
  const dimensionRef = `A1:${lastCol}${rowCount}`;

  const colWidths = columns.map((col, cIdx) => {
    let maxLen = String(col).length;
    for (const row of rows) {
      const val = row[cIdx];
      if (val !== null && val !== undefined) {
        const lines = String(val).split(/\r?\n/);
        for (const line of lines) {
          maxLen = Math.max(maxLen, line.length);
        }
      }
    }
    return Math.min(60, Math.max(12, maxLen + 4));
  });

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("");

  const headerCells = columns
    .map((col, cIdx) => buildCellXml(`${colIndexToLetter(cIdx)}1`, col, 2))
    .join("");
  const headerRowXml = `<row r="1" ht="24" customHeight="1">${headerCells}</row>`;

  const dataRowsXml = rows
    .map((row, rIdx) => {
      const excelRowNum = rIdx + 2;
      const cells = columns
        .map((_, cIdx) =>
          buildCellXml(`${colIndexToLetter(cIdx)}${excelRowNum}`, row[cIdx], 1),
        )
        .join("");
      return `<row r="${excelRowNum}">${cells}</row>`;
    })
    .join("");

  return (
    XML_HEADER +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="${dimensionRef}"/>` +
    `<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${headerRowXml}${dataRowsXml}</sheetData>` +
    `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>` +
    `</worksheet>`
  );
}

/**
 * Generates an `.xlsx` Buffer for the given sheet name, columns, and rows.
 */
export async function generateXlsxBuffer({ sheetName = "Submissions", columns, rows }) {
  const archive = archiver("zip", { zlib: { level: 6 } });
  const passThrough = new PassThrough();
  const chunks = [];

  const done = new Promise((resolve, reject) => {
    passThrough.on("data", (chunk) => chunks.push(chunk));
    passThrough.on("end", () => resolve(Buffer.concat(chunks)));
    passThrough.on("error", reject);
    archive.on("error", reject);
  });

  archive.pipe(passThrough);
  archive.append(buildContentTypesXml(), { name: "[Content_Types].xml" });
  archive.append(buildRootRelsXml(), { name: "_rels/.rels" });
  archive.append(buildCorePropsXml(), { name: "docProps/core.xml" });
  archive.append(buildAppPropsXml(), { name: "docProps/app.xml" });
  archive.append(buildWorkbookXml(sheetName), { name: "xl/workbook.xml" });
  archive.append(buildWorkbookRelsXml(), { name: "xl/_rels/workbook.xml.rels" });
  archive.append(buildStylesXml(), { name: "xl/styles.xml" });
  archive.append(buildWorksheetXml(columns, rows), { name: "xl/worksheets/sheet1.xml" });

  await archive.finalize();
  return done;
}
