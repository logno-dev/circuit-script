import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession, hashPassword, hashToken } from "@/lib/auth";

export async function POST(request: Request) {
  const { token, password } = await request.json();
  if (typeof password !== "string" || password.length < 10) {
    return NextResponse.json({ error: "Password must be at least 10 characters." }, { status: 400 });
  }
  const reset = db.prepare(`
    SELECT token_hash, user_id FROM password_resets
    WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
  `).get(hashToken(String(token ?? "")), new Date().toISOString()) as { token_hash: string; user_id: number } | undefined;
  if (!reset) return NextResponse.json({ error: "This reset link is invalid or expired." }, { status: 400 });

  const passwordHash = await hashPassword(password);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, reset.user_id);
    db.prepare("UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE token_hash = ?").run(reset.token_hash);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(reset.user_id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  await createSession(reset.user_id);
  return NextResponse.json({ ok: true });
}
