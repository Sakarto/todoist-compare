import { NextResponse, type NextRequest } from "next/server";
import { getProfile, setComment } from "@/lib/board";
import { readSession, SESSION_COOKIE } from "@/lib/session";

// Sets your own speech-bubble comment. An empty comment removes it.
export async function POST(req: NextRequest) {
  const uid = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!uid || !(await getProfile(uid))) return NextResponse.json({ error: "Join the board first." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const comment = await setComment(uid, String(body?.text ?? ""));
  return NextResponse.json({ ok: true, comment: comment || null });
}
