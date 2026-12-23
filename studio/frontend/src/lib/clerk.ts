/** Clerk is configured when its keys are in the environment
 *  (frontend/.env.local: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY).
 *
 *  There is no Clerk middleware (proxy.ts): nothing renders on the server from the
 *  session. Access is checked where the data is: the Python API verifies the session
 *  token on every /api call, and pages that need an account wait for it in the
 *  browser (components/site/RequireAuth). Clerk's middleware also hung every page
 *  request under `next dev` (Next 16.5.1, @clerk/nextjs 7.15.0). */
export const clerkConfigured = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
