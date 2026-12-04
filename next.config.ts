import type { NextConfig } from "next";
import path from "node:path";
import { existsSync } from "node:fs";

// Optional extra env folder for local development. Unset on Vercel and CI.
// process.loadEnvFile does not override variables that are already set,
// so platform variables (Vercel, CI, shell) win.
const externalEnvDir = process.env.AFTERBELL_ENV_DIR;
if (typeof externalEnvDir === "string" && externalEnvDir.trim() !== "") {
  const envFile = path.join(externalEnvDir.trim(), ".env");
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  } else {
    console.warn("AFTERBELL_ENV_DIR folder has no .env file.");
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // Ship recorded CMC snapshots with the API routes (read at runtime from data/snapshots).
  outputFileTracingIncludes: { "/api/**": ["./data/snapshots/**/*"] },
};

export default nextConfig;
