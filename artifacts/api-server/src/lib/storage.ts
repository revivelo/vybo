import { randomUUID } from "node:crypto";

function parseDataUri(input: string): {
  base64: string;
  mimeType: string;
  ext: string;
} | null {
  const match = input.match(/^data:(image\/(jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) return null;
  const mimeType =
    match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const ext = match[2].toLowerCase() === "jpeg" ? "jpg" : match[2].toLowerCase();
  return { base64: match[3], mimeType, ext };
}

export async function uploadPlanImageIfNeeded(
  rawImage: unknown,
  userId: string,
): Promise<string | null> {
  if (typeof rawImage !== "string") return null;
  const trimmed = rawImage.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const parsed = parseDataUri(trimmed);
  if (!parsed) return null;

  const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_PLAN_BUCKET?.trim() || "plan-images";

  if (!supabaseUrl || !serviceKey) {
    return null;
  }

  const filePath = `${userId}/${Date.now()}-${randomUUID()}.${parsed.ext}`;
  const buffer = Buffer.from(parsed.base64, "base64");

  const uploadRes = await fetch(
    `${supabaseUrl}/storage/v1/object/${bucket}/${filePath}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        "Content-Type": parsed.mimeType,
        "x-upsert": "true",
      },
      body: buffer,
    },
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Error subiendo imagen a Storage: ${errText}`);
  }

  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${filePath}`;
}