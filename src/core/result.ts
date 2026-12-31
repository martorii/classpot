/** Reasons an action can fail. Each has a text in the "Errors" section of the translations. */
export const errorCodes = [
  "not_allowed",
  "invalid_input",
  "slug_taken",
  "gym_not_found",
  "invite_invalid",
  "invite_wrong_email",
  "code_invalid",
  "too_many_attempts",
  "unexpected",
] as const;

export type ErrorCode = (typeof errorCodes)[number];
export type Result<T> = { ok: true; data: T } | { ok: false; error: ErrorCode };

export function success<T>(data: T): Result<T> {
  return { ok: true, data };
}

/** Database functions report failures as one of our codes. Anything else is a bug or an outage. */
export function failure(message: string): { ok: false; error: ErrorCode } {
  const error = errorCodes.find((code) => code === message);
  if (!error) console.error("Unexpected failure:", message);
  return { ok: false, error: error ?? "unexpected" };
}
