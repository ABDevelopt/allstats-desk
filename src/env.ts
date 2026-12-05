import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const shouldSkipValidation =
  Boolean(process.env.SKIP_ENV_VALIDATION) ||
  process.env.NODE_ENV === "test" ||
  Boolean(process.env.VITEST) ||
  process.env.NEXT_PHASE === "phase-production-build" ||
  process.env.CI === "true";

export const env = createEnv({
  server: {
    BPS_API_KEY: z.string().min(1).optional(),
    GEMINI_API_KEY: z.string().min(1).optional(),
    SESSION_HMAC_SECRET: z.string().min(16).optional(),
    TRUST_PROXY: z
      .enum(["cloudflare", "single-proxy", "none"])
      .default("none"),
    BPS_RERANKER_LOCAL_ONLY: z
      .enum(["0", "1", "true", "false"])
      .optional(),
    BPS_RERANKER_REVISION: z.string().min(1).max(128).optional(),
  },
  client: {
    NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
  },
  experimental__runtimeEnv: {
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  },
  skipValidation: shouldSkipValidation,
  emptyStringAsUndefined: true,
});
