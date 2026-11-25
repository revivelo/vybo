interface ParseResult {
  success: boolean;
  error?: { message: string };
}

interface ResponseSchema {
  safeParse(value: unknown): ParseResult;
}

export function validateResponse<T>(
  schema: ResponseSchema,
  value: T,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`API response validation failed: ${parsed.error?.message ?? "invalid response"}`);
  }
  return value;
}

export function isAdult(dateOfBirth: string, now = new Date()): boolean {
  const birthDate = new Date(`${dateOfBirth}T00:00:00.000Z`);
  if (
    Number.isNaN(birthDate.getTime()) ||
    birthDate.toISOString().slice(0, 10) !== dateOfBirth
  ) {
    return false;
  }
  const latestAdultBirthDate = new Date(now);
  latestAdultBirthDate.setUTCFullYear(latestAdultBirthDate.getUTCFullYear() - 18);
  return birthDate <= latestAdultBirthDate;
}

export function ageFromBirthDate(
  dateOfBirth: string,
  now = new Date(),
): number {
  const birthDate = new Date(`${dateOfBirth}T00:00:00.000Z`);
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const monthDifference = now.getUTCMonth() - birthDate.getUTCMonth();
  if (
    monthDifference < 0 ||
    (monthDifference === 0 && now.getUTCDate() < birthDate.getUTCDate())
  ) {
    age -= 1;
  }
  return age;
}
