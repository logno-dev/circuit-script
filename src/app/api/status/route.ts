import { NextResponse } from "next/server";
import { currentUser, hasUsers } from "@/lib/auth";

export async function GET() {
  return NextResponse.json({ initialized: hasUsers(), user: await currentUser() });
}
