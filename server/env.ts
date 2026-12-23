// Load .env.local then .env, the same files Next.js reads, so both processes share one config.
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });
