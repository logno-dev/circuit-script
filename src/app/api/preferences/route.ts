import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";

const editorThemes = new Set([
  "contrast",
  "dark",
  "light",
  "github-dark",
  "github-light",
  "kanagawa",
  "catppuccin-mocha",
  "catppuccin-latte",
  "one-dark",
  "dracula",
  "tokyo-night",
  "nord",
  "vscode-dark",
  "solarized-dark",
  "solarized-light",
]);

export async function PUT(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const editorTheme = String(body.editorTheme ?? "");
  if (!editorThemes.has(editorTheme)) {
    return NextResponse.json({ error: "Unknown editor theme." }, { status: 400 });
  }

  db.prepare("UPDATE users SET editor_theme = ? WHERE id = ?").run(editorTheme, user.id);
  return NextResponse.json({ editorTheme });
}
