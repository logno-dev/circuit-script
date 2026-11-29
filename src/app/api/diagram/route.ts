import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { DEFAULT_SOURCE } from "@/lib/default-source";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let diagram = db.prepare("SELECT id, title, source, updated_at FROM diagrams WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1")
    .get(user.id) as { id: number; title: string; source: string; updated_at: string } | undefined;
  if (!diagram) {
    const result = db.prepare("INSERT INTO diagrams (user_id, title, source) VALUES (?, ?, ?)")
      .run(user.id, "Starter circuit", DEFAULT_SOURCE);
    diagram = { id: Number(result.lastInsertRowid), title: "Starter circuit", source: DEFAULT_SOURCE, updated_at: new Date().toISOString() };
  }
  const diagrams = db.prepare(`
    SELECT id, title, source, updated_at FROM diagrams
    WHERE user_id = ? ORDER BY updated_at DESC
  `).all(user.id);
  return NextResponse.json({ diagram, diagrams });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { title, source } = await request.json();
  const safeTitle = String(title || "Untitled circuit").trim().slice(0, 120) || "Untitled circuit";
  const initialSource = typeof source === "string" && source.length <= 100_000 ? source : DEFAULT_SOURCE;
  const result = db.prepare("INSERT INTO diagrams (user_id, title, source) VALUES (?, ?, ?)")
    .run(user.id, safeTitle, initialSource);
  const diagram = db.prepare("SELECT id, title, source, updated_at FROM diagrams WHERE id = ?")
    .get(Number(result.lastInsertRowid));
  return NextResponse.json({ diagram });
}

export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, title, source } = await request.json();
  if (typeof source !== "string" || source.length > 100_000) {
    return NextResponse.json({ error: "Invalid source." }, { status: 400 });
  }
  const result = db.prepare(`
    UPDATE diagrams SET title = ?, source = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND user_id = ?
  `).run(String(title || "Untitled circuit").slice(0, 120), source, Number(id), user.id);
  if (!result.changes) return NextResponse.json({ error: "Diagram not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(new URL(request.url).searchParams.get("id"));
  const count = db.prepare("SELECT COUNT(*) AS count FROM diagrams WHERE user_id = ?")
    .get(user.id) as { count: number };
  if (count.count <= 1) {
    return NextResponse.json({ error: "Keep at least one project in the workspace." }, { status: 409 });
  }
  const result = db.prepare("DELETE FROM diagrams WHERE id = ? AND user_id = ?").run(id, user.id);
  if (!result.changes) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
