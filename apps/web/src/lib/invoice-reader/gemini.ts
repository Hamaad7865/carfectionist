import "server-only";

import { invoiceExtractionSchema, geminiInvoiceResponseSchema } from "./schema";
import type { InvoiceReader, InvoiceReaderInput, InvoiceExtraction } from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]*$/i;

const PROMPT = `Read every supplied page as one supplier document.
Extract only what is visibly present; use null for unreadable or absent fields.
Return a supplier invoice, credit note (a supplier document that returns goods or reduces what is owed;
keep its amounts as positive numbers), receipt, delivery note, quote, statement, or other document.
Keep every amount as a decimal number without currency symbols or thousands separators.
Preserve the printed unit price and line total. Indicate whether listed prices include VAT.
Confidence values must be from 0 to 1. Mauritius VAT is normally 15%, but do not invent a
VAT amount that is not visible. Do not infer product matches or catalogue prices.`;

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

export class InvoiceReaderConfigurationError extends Error {
  constructor(message = "Reading engine not configured. Add GEMINI_API_KEY to the web server environment.") {
    super(message);
    this.name = "InvoiceReaderConfigurationError";
  }
}

export class InvoiceReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceReadError";
  }
}

export function isGeminiInvoiceReaderConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export class GeminiInvoiceReader implements InvoiceReader {
  readonly engine = "google_gemini";
  readonly model: string;

  constructor(
    private readonly apiKey = process.env.GEMINI_API_KEY,
    model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
  ) {
    if (!apiKey?.trim()) throw new InvoiceReaderConfigurationError();
    const normalized = model.replace(/^models\//, "");
    if (!MODEL_PATTERN.test(normalized)) {
      throw new InvoiceReaderConfigurationError(
        "Reading engine not configured. GEMINI_MODEL must be a bare model id such as gemini-3.5-flash-lite.",
      );
    }
    this.model = normalized;
  }

  async read(input: InvoiceReaderInput): Promise<InvoiceExtraction> {
    if (!input.pages.length) throw new InvoiceReadError("No invoice pages were supplied.");

    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const payload = JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: PROMPT },
              ...input.pages.map((page) => ({
                inlineData: {
                  mimeType: page.mimeType,
                  data: page.base64,
                },
              })),
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: geminiInvoiceResponseSchema,
        },
      });
    // The reading model is sometimes "busy" for a few seconds (429/503). Wait and try again
    // twice before telling the person it failed.
    let response!: Response;
    for (let attempt = 0; ; attempt += 1) {
      response = await fetch(`${endpoint}?key=${encodeURIComponent(this.apiKey!.trim())}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        cache: "no-store",
      });
      if (!RETRYABLE_STATUS.has(response.status) || attempt >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
    let body: GeminiResponse;
    try {
      body = (await response.json()) as GeminiResponse;
    } catch {
      throw new InvoiceReadError(`Reading engine returned an invalid response (${response.status}).`);
    }
    if (!response.ok) {
      throw new InvoiceReadError(
        body.error?.message
          ? `Reading engine error: ${body.error.message}`
          : `Reading engine request failed (${response.status}).`,
      );
    }

    const text = body.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim();
    if (!text) {
      const reason = body.promptFeedback?.blockReason ?? body.candidates?.[0]?.finishReason;
      throw new InvoiceReadError(
        reason ? `Reading engine returned no extraction (${reason}).` : "Reading engine returned no extraction.",
      );
    }

    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new InvoiceReadError("Reading engine returned invalid JSON.");
    }
    const parsed = invoiceExtractionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new InvoiceReadError(
        `Reading engine returned fields that failed validation: ${parsed.error.issues
          .slice(0, 3)
          .map((issue) => issue.path.join(".") || "document")
          .join(", ")}.`,
      );
    }
    return parsed.data;
  }
}

export function arrayBufferToBase64(input: ArrayBuffer): string {
  const bytes = new Uint8Array(input);
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}
