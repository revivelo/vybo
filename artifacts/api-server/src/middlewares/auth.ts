import type { NextFunction, Request, Response } from "express";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, sessionsTable } from "@workspace/db";
import { verifyAccessToken } from "../lib/auth";

export interface RequestAuth {
  userId: string;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: RequestAuth;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authorization = req.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  try {
    const claims = verifyAccessToken(token);
    const [session] = await db
      .select({
        id: sessionsTable.id,
        userId: sessionsTable.userId,
      })
      .from(sessionsTable)
      .where(
        and(
          eq(sessionsTable.id, claims.sid),
          eq(sessionsTable.userId, claims.sub),
          isNull(sessionsTable.revokedAt),
          gt(sessionsTable.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!session) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    req.auth = { userId: claims.sub, sessionId: claims.sid };
    next();
  } catch {
    res.status(401).json({ error: "Authentication required." });
  }
}
