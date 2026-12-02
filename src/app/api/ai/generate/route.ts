import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { craftGenerationPrompt, DSL_SYSTEM_PROMPT } from "@/lib/ai-prompt";
import { interpret, validateComponentSource } from "@/lib/dsl";
import { decryptApiKey } from "@/lib/credentials";

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { mode, operation = "create", targetId, prompt, history } = await request.json();
  if (mode !== "project" && mode !== "component") {
    return NextResponse.json({ error: "Choose a valid generation target." }, { status: 400 });
  }
  if (operation !== "create" && operation !== "edit") {
    return NextResponse.json({ error: "Choose create or edit mode." }, { status: 400 });
  }
  if (typeof prompt !== "string" || prompt.trim().length < 8 || prompt.length > 8_000) {
    return NextResponse.json({ error: "Describe what you want to generate." }, { status: 400 });
  }
  const earlierRequests = Array.isArray(history)
    ? history.filter((item: unknown): item is string => typeof item === "string").slice(-6)
    : [];
  const conversationalRequest = earlierRequests.length
    ? `Conversation context (earliest to latest):\n${earlierRequests.map((item, index) => `${index + 1}. ${item}`).join("\n")}\n\nCurrent request:\n${prompt.trim()}`
    : prompt.trim();

  const libraries = db.prepare("SELECT name, source FROM component_files WHERE user_id = ? ORDER BY name")
    .all(user.id) as { name: string; source: string }[];
  let currentSource: string | undefined;
  if (operation === "edit") {
    const table = mode === "project" ? "diagrams" : "component_files";
    const current = db.prepare(`SELECT source FROM ${table} WHERE id = ? AND user_id = ?`)
      .get(Number(targetId), user.id) as { source: string } | undefined;
    if (!current) return NextResponse.json({ error: `The ${mode} to edit was not found.` }, { status: 404 });
    currentSource = current.source;
  }
  const credential = db.prepare(`
    SELECT encrypted_key, iv, auth_tag, model FROM openai_credentials WHERE user_id = ?
  `).get(user.id) as { encrypted_key: string; iv: string; auth_tag: string; model: string } | undefined;
  if (!credential) return NextResponse.json({ error: "Connect an OpenAI API key first." }, { status: 400 });

  let apiKey: string;
  try {
    apiKey = decryptApiKey(credential);
  } catch {
    return NextResponse.json({ error: "The stored API key could not be decrypted. Reconnect it after checking AUTH_SECRET." }, { status: 503 });
  }

  const openAiResponse = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: credential.model,
      instructions: DSL_SYSTEM_PROMPT,
      input: craftGenerationPrompt(mode, conversationalRequest, libraries, currentSource),
    }),
  });

  const result = await openAiResponse.json();
  if (!openAiResponse.ok) {
    const message = result?.error?.message ?? `OpenAI returned ${openAiResponse.status}.`;
    return NextResponse.json({ error: message }, { status: openAiResponse.status === 401 ? 401 : 502 });
  }

  const rawSource = extractOutputText(result);
  if (!rawSource) return NextResponse.json({ error: "OpenAI returned an empty response." }, { status: 502 });
  const source = stripCodeFence(rawSource);

  try {
    if (mode === "component") validateComponentSource(source);
    else interpret(source, libraries);
  } catch (error) {
    return NextResponse.json({
      error: `Generated source did not pass DSL validation: ${error instanceof Error ? error.message : "Unknown error"}`,
      source,
    }, { status: 422 });
  }

  return NextResponse.json({ source });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractOutputText(response: any) {
  if (typeof response.output_text === "string") return response.output_text;
  for (const item of response.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === "output_text" && typeof content.text === "string") return content.text;
    }
  }
  return "";
}

function stripCodeFence(value: string) {
  return value.trim().replace(/^```(?:javascript|js)?\s*/i, "").replace(/\s*```$/, "").trim();
}
