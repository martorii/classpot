export type DatabasePing = (signal: AbortSignal) => Promise<boolean>;

/** True only if the database answers in time. Never throws. */
export async function isDatabaseReachable(ping: DatabasePing, timeoutMs = 5000): Promise<boolean> {
  try {
    return await ping(AbortSignal.timeout(timeoutMs));
  } catch {
    return false;
  }
}
