import type { DocListRow } from "@/lib/supabase/queries/documents";

function csvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function selectedDocumentsCsv(rows: DocListRow[], selectedIds: string[]): string {
  const selected = new Set(selectedIds);
  const header = ["Number", "Customer", "Date", "Method", "Status", "Total (MUR)"];
  const body = rows
    .filter((row) => selected.has(row.id))
    .map((row) => [
      row.number ?? "Draft",
      row.customerName ?? "",
      row.issue_date ?? row.created_at.slice(0, 10),
      row.methodLabel,
      row.status.replaceAll("_", " "),
      Number(row.total_incl).toFixed(2),
    ]);
  return [header, ...body].map((line) => line.map(csvCell).join(",")).join("\r\n");
}
