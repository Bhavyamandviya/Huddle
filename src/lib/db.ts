import "server-only";
import type pg from "pg";
import { createPool } from "../../server/db";

// One pool per server process, surviving dev hot reloads.
const g = globalThis as unknown as { huddlePool?: pg.Pool };
export const pool = (g.huddlePool ??= createPool());
