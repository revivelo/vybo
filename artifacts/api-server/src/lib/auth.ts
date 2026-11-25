import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_DAYS = 30;
const PASSWORD_KEY_BYTES = 64;
const PASSWORD_SALT_BYTES = 16;
const dummyPasswordHash = scryptSync(
  "invalid-login-placeholder",
  "vinculo-auth-dummy-salt",
  PASSWORD_KEY_BYTES,
).toString("hex");

export interface AccessClaims {
  sub: string;
  sid: string;
  exp: number;
  iat: number;
}

export interface IssuedSession {
  sessionId: string;
  familyId: string;
  refreshToken: string;
  refreshTokenHash: string;
  refreshExpiresAt: Date;
  accessToken: string;
  accessTokenExpiresAt: string;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  return secret;
}

function derivePasswordKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, PASSWORD_KEY_BYTES, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(PASSWORD_SALT_BYTES).toString("hex");
  const key = await derivePasswordKey(password, salt);
  return `${salt}:${key.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null,
): Promise<boolean> {
  const [salt, expectedHex] = storedHash?.split(":") ?? [];
  const usableHash = salt && expectedHex ? storedHash : null;
  const activeSalt = usableHash ? salt : "vinculo-auth-dummy-salt";
  const expected = usableHash
    ? Buffer.from(expectedHex, "hex")
    : Buffer.from(dummyPasswordHash, "hex");
  const derived = await derivePasswordKey(password, activeSalt);
  return (
    expected.length === derived.length &&
    timingSafeEqual(expected, derived) &&
    Boolean(usableHash)
  );
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createIssuedSession(
  userId: string,
  familyId: string = randomUUID(),
): IssuedSession {
  const sessionId = randomUUID();
  const refreshToken = randomBytes(48).toString("base64url");
  const refreshExpiresAt = new Date(
    Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );
  const accessTokenExpiresAt = new Date(
    Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000,
  );
  return {
    sessionId,
    familyId,
    refreshToken,
    refreshTokenHash: hashRefreshToken(refreshToken),
    refreshExpiresAt,
    accessToken: issueAccessToken(userId, sessionId, accessTokenExpiresAt),
    accessTokenExpiresAt: accessTokenExpiresAt.toISOString(),
  };
}

export function issueAccessToken(
  userId: string,
  sessionId: string,
  expiresAt: Date,
): string {
  const issuedAt = Math.floor(Date.now() / 1000);
  return signPayload({
    sub: userId,
    sid: sessionId,
    iat: issuedAt,
    exp: Math.floor(expiresAt.getTime() / 1000),
  });
}

function signPayload(payload: AccessClaims): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const unsigned = `${header}.${body}`;
  const signature = createHmac("sha256", getSessionSecret())
    .update(unsigned)
    .digest("base64url");
  return `${unsigned}.${signature}`;
}

export function verifyAccessToken(token: string): AccessClaims {
  const [headerPart, payloadPart, signaturePart, extra] = token.split(".");
  if (!headerPart || !payloadPart || !signaturePart || extra) {
    throw new Error("Invalid token.");
  }

  const header = JSON.parse(
    Buffer.from(headerPart, "base64url").toString("utf8"),
  ) as { alg?: unknown; typ?: unknown };
  if (header.alg !== "HS256" || header.typ !== "JWT") {
    throw new Error("Invalid token.");
  }

  const unsigned = `${headerPart}.${payloadPart}`;
  const expectedSignature = createHmac("sha256", getSessionSecret())
    .update(unsigned)
    .digest();
  const receivedSignature = Buffer.from(signaturePart, "base64url");
  if (
    expectedSignature.length !== receivedSignature.length ||
    !timingSafeEqual(expectedSignature, receivedSignature)
  ) {
    throw new Error("Invalid token.");
  }

  const payload = JSON.parse(
    Buffer.from(payloadPart, "base64url").toString("utf8"),
  ) as Partial<AccessClaims>;
  if (
    typeof payload.sub !== "string" ||
    typeof payload.sid !== "string" ||
    typeof payload.exp !== "number" ||
    typeof payload.iat !== "number" ||
    payload.exp <= Math.floor(Date.now() / 1000)
  ) {
    throw new Error("Invalid token.");
  }

  return payload as AccessClaims;
}
