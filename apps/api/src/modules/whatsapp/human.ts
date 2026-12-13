/**
 * Pace of a person on WhatsApp for the support number (ADR-051): read after a moment, "digitando…"
 * for about as long as the text would take to type, a breath between messages. Instant, identical
 * bursts are what gets an unofficial number blocked.
 */
export type Pace = {
  /** Before the blue ticks. */
  read: () => number
  /** "digitando…" for this text; the time the AI already took is discounted by the caller. */
  typing: (text: string) => number
  /** Between two messages of the same answer. */
  between: () => number
}

const jitter = (ms: number, random: () => number) => Math.round(ms * (0.8 + random() * 0.4))

export function humanPace(random: () => number = Math.random): Pace {
  return {
    read: () => jitter(2000, random),
    // About 25 characters per second (a fast typist on the phone), from 3 s up to 14 s.
    typing: (text) => jitter(Math.min(14_000, Math.max(3_000, text.length * 40)), random),
    between: () => jitter(2500, random),
  }
}

export const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
