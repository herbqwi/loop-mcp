import { getDbPath } from "./db.js";

export const HUB_HOST = "127.0.0.1";
export const HUB_PORT = 8787;
export const HUB_BASE_URL = `http://${HUB_HOST}:${HUB_PORT}`;
export const ADMIN_TOKEN = "loop-local-admin-token";
export const INTERNAL_TOKEN = "loop-local-internal-token";
export const CORS_ALLOWED_ORIGINS = ["http://localhost:5173"];
export const OUTBOUND_LEASE_MS = 90_000;

export interface HubConfig {
  host: string;
  port: number;
  dbPath: string;
  adminToken: string;
  internalToken: string;
  corsOrigins: string[];
  outboundLeaseMs: number;
}

export function getHubConfig(): HubConfig {
  return {
    host: HUB_HOST,
    port: HUB_PORT,
    dbPath: getDbPath(),
    adminToken: ADMIN_TOKEN,
    internalToken: INTERNAL_TOKEN,
    corsOrigins: CORS_ALLOWED_ORIGINS,
    outboundLeaseMs: OUTBOUND_LEASE_MS,
  };
}
