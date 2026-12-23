"use client";

import { useEffect } from "react";
import { REALTIME_URL } from "@/lib/realtime";

/** Pings the realtime server on first page load so a sleeping free-tier host starts waking
 *  while the visitor is still reading the landing page or picking a name. */
export function WakeRealtime() {
  useEffect(() => {
    fetch(`${REALTIME_URL}/health`, { mode: "no-cors", cache: "no-store" }).catch(() => {});
  }, []);
  return null;
}
