import { describe, it, expect } from "vitest";
import { canCancel, canRetry, countJobs, filterJobs, jobTime, type PrintJobRow } from "./print-job-log";

const job = (over: Partial<PrintJobRow>): PrintJobRow => ({
  id: "j",
  documentId: "d",
  number: "INV-0001",
  docType: "invoice",
  status: "printed",
  copies: 1,
  attempts: 1,
  error: null,
  createdAt: "2026-12-02T10:51:00Z",
  finishedAt: null,
  requestedBy: null,
  deviceCode: null,
  stationName: null,
  ...over,
});

const jobs = [
  job({ id: "a", number: "INV-0001", status: "printed" }),
  job({ id: "b", number: "INV-0002", status: "failed" }),
  job({ id: "c", number: "A0003", status: "queued" }),
  job({ id: "d", number: "CN-0004", status: "claimed" }),
];

describe("print job log", () => {
  it("counts waiting as queued plus printing", () => {
    expect(countJobs(jobs)).toEqual({ all: 4, failed: 1, waiting: 2, printed: 1 });
  });

  it("filters by chip and by document number", () => {
    expect(filterJobs(jobs, "failed", "").map((j) => j.id)).toEqual(["b"]);
    expect(filterJobs(jobs, "waiting", "").map((j) => j.id)).toEqual(["c", "d"]);
    expect(filterJobs(jobs, "all", " inv-000 ").map((j) => j.id)).toEqual(["a", "b"]);
    expect(filterJobs(jobs, "printed", "a0003")).toEqual([]);
  });

  it("retries only failed jobs and cancels only ones not yet picked up", () => {
    expect(["queued", "claimed", "printed", "failed"].filter((s) => canRetry(s as never))).toEqual(["failed"]);
    expect(["queued", "claimed", "printed", "failed"].filter((s) => canCancel(s as never))).toEqual(["queued"]);
  });

  it("shows the time in Mauritius", () => {
    expect(jobTime("2026-12-02T10:51:00Z")).toBe("2 Dec 14:51");
    expect(jobTime("2026-12-31T21:05:00Z")).toBe("1 Jan 01:05");
  });
});
