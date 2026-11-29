import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { encryptApiKey, encryptionAvailable } from "@/lib/credentials";

type CredentialSummary = { key_hint: string; model: string };

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const credential = db.prepare("SELECT key_hint, model FROM openai_credentials WHERE user_id = ?")
    .get(user.id) as CredentialSummary | undefined;
  return NextResponse.json({
    available: encryptionAvailable(),
    connected: Boolean(credential),
    keyHint: credential?.key_hint ?? null,
    model: credential?.model ?? "gpt-5-mini",
  });
}

export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!encryptionAvailable()) {
    return NextResponse.json({ error: "Set AUTH_SECRET to at least 32 characters before storing an API key." }, { status: 503 });
  }

  const { apiKey, model } = await request.json();
  const safeModel = String(model || "gpt-5-mini").trim().slice(0, 120);
  const existing = db.prepare("SELECT user_id FROM openai_credentials WHERE user_id = ?").get(user.id);

  if (typeof apiKey === "string" && apiKey.trim()) {
    const encrypted = encryptApiKey(apiKey.trim());
    db.prepare(`
      INSERT INTO openai_credentials (user_id, encrypted_key, iv, auth_tag, key_hint, model)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        encrypted_key = excluded.encrypted_key,
        iv = excluded.iv,
        auth_tag = excluded.auth_tag,
        key_hint = excluded.key_hint,
        model = excluded.model,
        updated_at = CURRENT_TIMESTAMP
    `).run(user.id, encrypted.encryptedKey, encrypted.iv, encrypted.authTag, encrypted.keyHint, safeModel);
    return NextResponse.json({ connected: true, keyHint: encrypted.keyHint, model: safeModel });
  }

  if (!existing) return NextResponse.json({ error: "Enter an OpenAI API key." }, { status: 400 });
  db.prepare("UPDATE openai_credentials SET model = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?")
    .run(safeModel, user.id);
  return NextResponse.json({ connected: true, model: safeModel });
}

export async function DELETE() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  db.prepare("DELETE FROM openai_credentials WHERE user_id = ?").run(user.id);
  return NextResponse.json({ ok: true });
}
