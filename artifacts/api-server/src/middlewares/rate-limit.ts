import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";

interface Bucket {
  count: number;
  resetsAt: number;
}

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 60_000;
const MAX_ENTRIES = 10_000;

function cleanupExpiredBuckets(now: number): void {
  if (buckets.size <= MAX_ENTRIES) {
    return;
  }

  for (const [entryKey, bucket] of buckets) {
    if (bucket.resetsAt <= now) {
      buckets.delete(entryKey);
    }
    if (buckets.size <= MAX_ENTRIES * 0.8) {
      break;
    }
  }
}

function requestKey(req: Request, scope: string): string {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const email =
    req.body && typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  const emailHash = email
    ? createHash("sha256").update(email).digest("hex")
    : "no-email";
  return `${scope}:${ip}:${emailHash}`;
}

export function rateLimitAuth(maxRequests = 12): RequestHandler {
  return (req, res, next) => {
    const key = requestKey(req, "auth");
    const now = Date.now();
    const current = buckets.get(key);

    if (!current || current.resetsAt <= now) {
      buckets.set(key, { count: 1, resetsAt: now + WINDOW_MS });
      cleanupExpiredBuckets(now);
      next();
      return;
    }

    current.count += 1;
    if (current.count > maxRequests) {
      res.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((current.resetsAt - now) / 1000))),
      );
      res.status(429).json({ error: "Too many requests. Try again shortly." });
      return;
    }

    next();
  };
}

export function rateLimitUser(
  scope: string,
  maxRequests = 10,
  windowMs = 5 * 60_000,
): RequestHandler {
  return (req, res, next) => {
    const identity = req.auth?.userId || req.ip || req.socket.remoteAddress || "unknown";
    const key = `${scope}:${identity}`;
    const now = Date.now();
    const current = buckets.get(key);

    if (!current || current.resetsAt <= now) {
      buckets.set(key, { count: 1, resetsAt: now + windowMs });
      cleanupExpiredBuckets(now);
      next();
      return;
    }

    current.count += 1;
    if (current.count > maxRequests) {
      res.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((current.resetsAt - now) / 1000))),
      );
      res.status(429).json({ error: "Too many requests. Try again shortly." });
      return;
    }

    next();
  };
}