import crypto from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { logger } from "../lib/logger";
import { requireAuth } from "../middlewares/auth";
import { rateLimitUser } from "../middlewares/rate-limit";

const router: IRouter = Router();

export type VerificationAction =
  | "BLINK"
  | "TURN_LEFT"
  | "TURN_RIGHT"
  | "SMILE";

interface ChallengeRecord {
  challengeId: string;
  userId: string;
  action: VerificationAction;
  createdAt: number;
  expiresAt: number;
}

interface SubmitPayload {
  challengeId: string;
  beforeImageBase64: string;
  afterImageBase64: string;
}

const ACTIONS: VerificationAction[] = [
  "BLINK",
  "TURN_LEFT",
  "TURN_RIGHT",
  "SMILE",
];

const CHALLENGE_TTL_MS = 2 * 60 * 1000; // 2 minutos
const MAX_BASE64_CHARS = 3_500_000; // ~2.6 MB por imagen en base64

const activeChallenges = new Map<string, ChallengeRecord>();

setInterval(() => {
  const now = Date.now();
  for (const [id, record] of activeChallenges.entries()) {
    if (record.expiresAt <= now) {
      activeChallenges.delete(id);
    }
  }
}, 60_000).unref();

function normalizeBase64(input: string): string {
  const commaIndex = input.indexOf(",");
  return commaIndex >= 0 ? input.slice(commaIndex + 1).trim() : input.trim();
}

function parseSubmitPayload(body: unknown): SubmitPayload | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const record = body as Record<string, unknown>;
  const { challengeId, beforeImageBase64, afterImageBase64 } = record;

  if (
    typeof challengeId !== "string" ||
    challengeId.trim().length < 8 ||
    challengeId.trim().length > 128
  ) {
    return null;
  }

  if (
    typeof beforeImageBase64 !== "string" ||
    beforeImageBase64.trim().length < 32
  ) {
    return null;
  }

  if (
    typeof afterImageBase64 !== "string" ||
    afterImageBase64.trim().length < 32
  ) {
    return null;
  }

  return {
    challengeId: challengeId.trim(),
    beforeImageBase64,
    afterImageBase64,
  };
}

function evaluateFrames(beforeRaw: string, afterRaw: string): {
  passed: boolean;
  reason?: string;
} {
  const beforeB64 = normalizeBase64(beforeRaw);
  const afterB64 = normalizeBase64(afterRaw);

  if (
    beforeB64.length === 0 ||
    afterB64.length === 0 ||
    beforeB64.length > MAX_BASE64_CHARS ||
    afterB64.length > MAX_BASE64_CHARS
  ) {
    return { passed: false, reason: "INVALID_IMAGE_SIZE" };
  }

  let beforeBuf: Buffer;
  let afterBuf: Buffer;

  try {
    beforeBuf = Buffer.from(beforeB64, "base64");
    afterBuf = Buffer.from(afterB64, "base64");
  } catch {
    return { passed: false, reason: "INVALID_BASE64" };
  }

  if (beforeBuf.byteLength < 2_000 || afterBuf.byteLength < 2_000) {
    return { passed: false, reason: "FRAME_TOO_SMALL" };
  }

  const beforeHash = crypto.createHash("sha256").update(beforeBuf).digest("hex");
  const afterHash = crypto.createHash("sha256").update(afterBuf).digest("hex");

  if (beforeHash === afterHash) {
    return { passed: false, reason: "STATIC_DUPLICATE_FRAME" };
  }

  const minLen = Math.min(beforeBuf.byteLength, afterBuf.byteLength);
  const sampleStep = Math.max(1, Math.floor(minLen / 512));
  let diffSamples = 0;
  let totalSamples = 0;

  for (let i = 0; i < minLen; i += sampleStep) {
    totalSamples++;
    if (Math.abs(beforeBuf[i]! - afterBuf[i]!) > 8) {
      diffSamples++;
    }
  }

  const changeRatio = totalSamples > 0 ? diffSamples / totalSamples : 0;
  if (changeRatio < 0.03) {
    return { passed: false, reason: "INSUFFICIENT_MOTION" };
  }

  return { passed: true };
}

async function markUserVerificationStatus(
  userId: string,
  status: "VERIFIED" | "FAILED",
): Promise<boolean> {
  const [updated] = await db
    .update(usersTable)
    .set({
      verificationStatus: status,
      updatedAt: new Date(),
    })
    .where(eq(usersTable.id, userId))
    .returning({ id: usersTable.id });

  if (!updated) {
    return false;
  }

  logger.info({ userId, status }, "Updated user Real Check verification status");
  return true;
}

router.post(
  "/verification/challenge",
  requireAuth,
  rateLimitUser("verification", 12, 5 * 60_000),
  async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth!.userId;

    for (const [id, record] of activeChallenges.entries()) {
      if (record.userId === userId) {
        activeChallenges.delete(id);
      }
    }

    const challengeId = crypto.randomUUID();
    const action = ACTIONS[crypto.randomInt(0, ACTIONS.length)]!;
    const now = Date.now();
    const expiresAt = now + CHALLENGE_TTL_MS;

    activeChallenges.set(challengeId, {
      challengeId,
      userId,
      action,
      createdAt: now,
      expiresAt,
    });

    res.status(201).json({
      challengeId,
      action,
      expiresAt: new Date(expiresAt).toISOString(),
    });
  },
);

router.post(
  "/verification/submit",
  requireAuth,
  rateLimitUser("verification", 10, 5 * 60_000),
  async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth!.userId;

    const parsed = parseSubmitPayload(req.body);
    if (!parsed) {
      res.status(400).json({
        error: "Invalid verification payload",
      });
      return;
    }

    const { challengeId, beforeImageBase64, afterImageBase64 } = parsed;
    const challenge = activeChallenges.get(challengeId);

    if (challenge) {
      activeChallenges.delete(challengeId);
    }

    if (!challenge || challenge.userId !== userId) {
      res.status(400).json({
        verified: false,
        verificationStatus: "FAILED",
        reason: "INVALID_CHALLENGE",
      });
      return;
    }

    if (Date.now() > challenge.expiresAt) {
      await markUserVerificationStatus(userId, "FAILED");
      res.status(400).json({
        verified: false,
        verificationStatus: "EXPIRED",
        reason: "CHALLENGE_EXPIRED",
      });
      return;
    }

    const evaluation = evaluateFrames(beforeImageBase64, afterImageBase64);
    const nextStatus = evaluation.passed ? "VERIFIED" : "FAILED";
    const updated = await markUserVerificationStatus(userId, nextStatus);

    if (!updated) {
      res.status(404).json({ error: "Profile not found." });
      return;
    }

    res.status(200).json({
      verified: evaluation.passed,
      verificationStatus: nextStatus,
      reason: evaluation.reason ?? null,
      verifiedAt: evaluation.passed ? new Date().toISOString() : null,
    });
  },
);

export default router;