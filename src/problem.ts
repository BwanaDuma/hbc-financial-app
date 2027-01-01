/** A problem whose message is written for the treasurer and can be shown as it is. */
export class Problem extends Error {}

/** Shows our own messages, and hides technical ones behind `fallback`. */
export function explain(error: unknown, fallback: string): string {
  if (error instanceof Problem) return error.message;
  console.error(error);
  return fallback;
}
