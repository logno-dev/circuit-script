import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const files = db.prepare(`
    SELECT id, name, source, updated_at
    FROM component_files WHERE user_id = ? ORDER BY name
  `).all(user.id);
  return NextResponse.json({ files });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json();
  const name = slug(String(body.name ?? ""));
  if (!name) return NextResponse.json({ error: "Enter a component file name." }, { status: 400 });
  const symbol = pascalCase(name);
  const template = body.template === "board" ? "board" : "component";
  const source = template === "board" ? `export const ${symbol} = defineBoard({
  label: "${symbol.toUpperCase()}",
  width: 230,
  height: 180,
  pins: {
    top: ["A0", "A1"],
    right: ["D9", "D10"],
    bottom: ["GND"],
    left: ["5V", "3V3"]
  },
  artwork: [
    {
      type: "connector",
      connector: "usb-c",
      side: "left",
      position: 0.5,
      label: "USB"
    },
    {
      type: "chip",
      x: 82,
      y: 60,
      width: 72,
      height: 46,
      label: "MCU",
      package: "qfn"
    }
  ]
})
` : `export const ${symbol} = defineComponent({
  label: "${symbol.toUpperCase()}",
  width: 120,
  height: 80,
  pins: {
    left: ["VCC", "INPUT"],
    right: ["OUTPUT", "GND"]
  },
  artwork: [
    { type: "label", x: 18, y: 44, text: "${symbol.toUpperCase()}" }
  ]
})
`;
  try {
    const result = db.prepare("INSERT INTO component_files (user_id, name, source) VALUES (?, ?, ?)")
      .run(user.id, name, source);
    return NextResponse.json({
      file: { id: Number(result.lastInsertRowid), name, source, updated_at: new Date().toISOString() },
      symbol,
    });
  } catch {
    return NextResponse.json({ error: "A component file with that name already exists." }, { status: 409 });
  }
}

export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, source } = await request.json();
  if (typeof source !== "string" || source.length > 100_000) {
    return NextResponse.json({ error: "Invalid component source." }, { status: 400 });
  }
  const result = db.prepare(`
    UPDATE component_files SET source = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND user_id = ?
  `).run(source, Number(id), user.id);
  if (!result.changes) return NextResponse.json({ error: "Component file not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(new URL(request.url).searchParams.get("id"));
  const result = db.prepare("DELETE FROM component_files WHERE id = ? AND user_id = ?").run(id, user.id);
  if (!result.changes) return NextResponse.json({ error: "Component file not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

function slug(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

function pascalCase(value: string) {
  const symbol = value.split("-").filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join("");
  return /^\d/.test(symbol) ? `Board${symbol}` : symbol || "CustomBoard";
}
