import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  DEFAULT_GEMINI_MODEL,
  GeminiInvoiceReader,
  InvoiceReaderConfigurationError,
} from "./gemini";

describe("GeminiInvoiceReader configuration", () => {
  it("uses the live-tested model by default", () => {
    expect(new GeminiInvoiceReader("test-key").model).toBe(DEFAULT_GEMINI_MODEL);
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
  });

  it("accepts a bare or models/ prefixed override", () => {
    expect(new GeminiInvoiceReader("test-key", "gemini-3.8-flash").model).toBe("gemini-3.8-flash");
    expect(new GeminiInvoiceReader("test-key", "models/gemini-3.8-flash").model).toBe("gemini-3.8-flash");
  });

  it("rejects a model id that could alter the REST path", () => {
    expect(() => new GeminiInvoiceReader("test-key", "../other:generateContent")).toThrow(
      InvoiceReaderConfigurationError,
    );
  });
});
