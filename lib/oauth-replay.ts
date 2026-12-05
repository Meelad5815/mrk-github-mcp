import { createHash } from "node:crypto";

/**
 * Atomically consume an OAuth authorization code using Upstash Redis.
 * SET ... NX EX is one atomic Redis operation, so only one token exchange wins.
 * Fail closed: missing configuration or Redis errors must never permit replay.
 */
export async function consumeAuthorizationCode(jti: string): Promise<"consumed" | "replayed"> {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!rawUrl || !token) throw new Error("OAuth replay protection storage is not configured");

  const endpoint = new URL(rawUrl);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) {
    throw new Error("Invalid Upstash Redis REST URL configuration");
  }

  const key = "mrk:oauth:authorization-code:" +
    createHash("sha256").update(jti).digest("hex");

  const response = await fetch(endpoint.toString().replace(/\/$/, ""), {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", key, "1", "NX", "EX", "120"]),
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });

  if (!response.ok) throw new Error("OAuth replay protection storage request failed");
  const result = await response.json().catch(() => null);
  if (result?.result === "OK") return "consumed";
  if (result?.result === null) return "replayed";
  throw new Error("Unexpected OAuth replay protection storage response");
}
