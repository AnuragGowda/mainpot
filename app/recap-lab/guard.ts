/** Keep the internal recap lab unavailable in production unless explicitly enabled for local/CI tests. */
export function isRecapLabAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV !== "production") return true;
  return env.MAINPOT_ENABLE_RECAP_LAB === "1";
}
