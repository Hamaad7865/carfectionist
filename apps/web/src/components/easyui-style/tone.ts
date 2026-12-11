// One place for the status colours of the newer screens (supplier bills, P&L, bills to pay).
// They read the --color-*-ink / -soft tokens in globals.css, which flip in dark mode and in
// the tyre-centre brand, so no screen needs a hex value.
export type Tone = "neutral" | "info" | "good" | "warn" | "bad";

export const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-body",
  info: "text-info-ink",
  good: "text-good-ink",
  warn: "text-warn-ink",
  bad: "text-bad-ink",
};

export const TONE_SOFT: Record<Tone, string> = {
  neutral: "bg-sub text-body",
  info: "bg-info-soft text-info-ink",
  good: "bg-good-soft text-good-ink",
  warn: "bg-warn-soft text-warn-ink",
  bad: "bg-bad-soft text-bad-ink",
};

/** Solid colour for a small dot or a bar fill. */
export const TONE_SOLID: Record<Tone, string> = {
  neutral: "bg-faint",
  info: "bg-brand",
  good: "bg-mint",
  warn: "bg-amber",
  bad: "bg-rose",
};
