import { unzipSync, strFromU8 } from "fflate";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  BOARD_CATALOG,
  boardFileName,
  compileImportedBoard,
  importFritzingPart,
  importPinoutBoard,
  ImportedBoard,
} from "@/lib/board-import";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ boards: BOARD_CATALOG });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let board: ImportedBoard;
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File) || file.size > 5_000_000) {
        return NextResponse.json({ error: "Choose an .fzp or .fzpz file smaller than 5 MB." }, { status: 400 });
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      let xml: string;
      let sourceName = file.name;
      if (file.name.toLowerCase().endsWith(".fzpz")) {
        const archive = unzipSync(bytes);
        const entry = Object.entries(archive).find(([name]) => name.toLowerCase().endsWith(".fzp"));
        if (!entry) throw new Error("The Fritzing archive does not contain an .fzp definition");
        sourceName = entry[0];
        xml = strFromU8(entry[1]);
      } else {
        xml = strFromU8(bytes);
      }
      board = importFritzingPart(xml, sourceName);
    } else {
      const { id } = await request.json();
      const item = BOARD_CATALOG.find((candidate) => candidate.id === id);
      if (!item) return NextResponse.json({ error: "Unknown catalog board." }, { status: 404 });
      const sourceUrl = `https://raw.githubusercontent.com/pinout-xyz/pinout-2024/main/boards/${encodeURIComponent(item.id)}.json`;
      const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error("The public pinout source could not be loaded");
      board = importPinoutBoard(item.id, await response.json());
    }

    const name = boardFileName(board.name);
    const source = compileImportedBoard(board);
    const result = db.prepare("INSERT INTO component_files (user_id, name, source) VALUES (?, ?, ?)")
      .run(user.id, name, source);
    return NextResponse.json({
      file: { id: Number(result.lastInsertRowid), name, source, updated_at: new Date().toISOString() },
    });
  } catch (error) {
    const duplicate = error instanceof Error && error.message.includes("UNIQUE constraint");
    return NextResponse.json({
      error: duplicate
        ? "A component file with this name already exists."
        : error instanceof Error ? error.message : "Could not import board.",
    }, { status: duplicate ? 409 : 400 });
  }
}
