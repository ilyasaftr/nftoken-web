/**
 * Server startup hook (Next.js instrumentation).
 * Starts the pool auto-recheck timer so cookies are refreshed every
 * 15 minutes whether or not anyone visits the site.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startAutoRecheckTimer } = await import("./lib/pool");
  startAutoRecheckTimer();
}
