import { NextResponse } from "next/server";
import { createSession, hashPassword, hasUsers } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(request: Request) {
  if (hasUsers()) return NextResponse.json({ error: "This workspace is already configured." }, { status: 409 });
  const { name, email, password } = await request.json();
  if (!name?.trim() || !email?.includes("@") || typeof password !== "string" || password.length < 10) {
    return NextResponse.json({ error: "Enter a name, valid email, and password of at least 10 characters." }, { status: 400 });
  }
  const result = db.prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)")
    .run(name.trim(), email.trim().toLowerCase(), await hashPassword(password));
  await createSession(Number(result.lastInsertRowid));
  return NextResponse.json({ ok: true });
}
