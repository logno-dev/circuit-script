import { NextResponse } from "next/server";
import { createSession, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(request: Request) {
  const { email, password } = await request.json();
  const user = db.prepare("SELECT id, password_hash FROM users WHERE email = ?")
    .get(String(email ?? "").trim().toLowerCase()) as { id: number; password_hash: string } | undefined;
  if (!user || !(await verifyPassword(String(password ?? ""), user.password_hash))) {
    return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
  }
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}
