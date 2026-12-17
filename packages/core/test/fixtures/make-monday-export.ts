// packages/core/test/fixtures/make-monday-export.ts
// Writes monday-export.xlsx in the layout of monday.com's Excel export. Run it once and commit the output:
//   pnpm --filter @tuesday/core exec tsx test/fixtures/make-monday-export.ts
import ExcelJS from "exceljs";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const HEADER = ["Name", "Subitems", "Owner", "Status", "Due date", "Budget", "Brief"];

const workbook = new ExcelJS.Workbook();
const sheet = workbook.addWorksheet("Marketing Launch");
sheet.addRow(["Marketing Launch"]);
sheet.addRow([]);
sheet.addRow(["This week"]);
sheet.addRow(HEADER);
sheet.addRow(["Write brief", "Draft outline, Review outline, Fix typos", "Dana Tester", "Working on it", day("2026-11-20"), 1200,
  { text: "https://example.com/brief", hyperlink: "https://example.com/brief" }]);
sheet.addRow(["Subitems", "Name", "Owner", "Status"]);
sheet.addRow([null, "Draft outline", "Dana Tester", "Done"]);
sheet.addRow([null, "Review outline", null, "Working on it"]);
sheet.addRow([null, "Fix typos", "Dana Tester", "Done"]);
sheet.addRow(["Book venue", null, "Sam Teammate", "Stuck", day("2026-11-25"), 5000]);
sheet.addRow([]);
sheet.addRow(["Next week"]);
sheet.addRow(HEADER);
sheet.addRow(["Send invites", null, "Dana Tester", "Working on it", day("2026-12-01"), 300]);
sheet.addRow(["Order swag", null, null, "Done", day("2026-12-02"), 800]);

await workbook.xlsx.writeFile(new URL("./monday-export.xlsx", import.meta.url).pathname);
console.log("wrote monday-export.xlsx");
