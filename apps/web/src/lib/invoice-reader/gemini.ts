import "server-only";

import { invoiceExtractionSchema, geminiInvoiceResponseSchema } from "./schema";
import type { InvoiceReader, InvoiceReaderInput, InvoiceExtraction } from "./types";

const ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

const PROMPT = `Read every supplied page as one supplier document.
Extract only what is visibly present; use null for unreadable or absent fields.
Return a supplier invoice, receipt, delivery note, quote, statement, or other document.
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
  constructor() {
    super("Reading engine not configured. Add GEMINI_API_KEY to the web server environment.");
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
  readonly model = "gemini-2.5-flash";

  constructor(private readonly apiKey = process.env.GEMINI_API_KEY) {
    if (!apiKey?.trim()) throw new InvoiceReaderConfigurationError();
  }

  async read(input: InvoiceReaderInput): Promise<InvoiceExtraction> {
    if (!input.pages.length) throw new InvoiceReadError("No invoice pages were supplied.");

    const response = await fetch(`${ENDPOINT}?key=${encodeURIComponent(this.apiKey!.trim())}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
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
      }),
      cache: "no-store",
    });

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
