import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashToken } from "@/lib/auth";
import { sendPasswordReset } from "@/lib/email";

export async function POST(request: Request) {
  const { email } = await request.json();
  const user = db.prepare("SELECT id, name, email FROM users WHERE email = ?")
    .get(String(email ?? "").trim().toLowerCase()) as { id: number; name: string; email: string } | undefined;
  if (user) {
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    db.prepare("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?").run(user.id, new Date().toISOString());
    db.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .run(hashToken(token), user.id, expires);
    const origin = process.env.APP_URL ?? new URL(request.url).origin;
    await sendPasswordReset(user.email, user.name, `${origin}/reset-password?token=${token}`);
  }
  return NextResponse.json({ ok: true });
}
