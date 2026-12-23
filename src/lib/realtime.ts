// Where the browser reaches the Socket.IO server. In production this is a separate host
// (free tiers sleep when idle), so the UI explains a slow first connect instead of failing.
export const REALTIME_URL = process.env.NEXT_PUBLIC_REALTIME_URL ?? "http://localhost:4002";
export const REALTIME_IS_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(REALTIME_URL);
