import { NextRequest, NextResponse } from "next/server";
import { requireAuth, handleAuthError } from "@/lib/api-auth";
import { userRepository } from "@/lib/repositories";

export const dynamic = "force-dynamic";

/**
 * POST /api/users/me
 * Creates the signed-in user's profile on first login, otherwise records the login.
 * Replaces the browser's direct Firestore writes from AuthContext.
 * Body (optional): { name?: string, image?: string }
 * The role is always "user" for new profiles; it is never taken from the request.
 */
export async function POST(req: NextRequest) {
  let user;
  try {
    user = await requireAuth(req);
  } catch (error) {
    const { status, message } = handleAuthError(error as Error);
    return NextResponse.json({ success: false, error: message }, { status });
  }

  const body = (await req.json().catch(() => ({}))) as { name?: unknown; image?: unknown };
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 200) : "";
  const image = typeof body.image === "string" && body.image.startsWith("https://") ? body.image.slice(0, 1000) : undefined;

  try {
    const existing = await userRepository.findById(user.uid);
    if (!existing) {
      const now = new Date();
      await userRepository.create(user.uid, {
        email: user.email || "",
        name,
        ...(image ? { image } : {}),
        role: "user",
        createdAt: now,
        updatedAt: now,
      });
      return NextResponse.json({ success: true, created: true });
    }

    await userRepository.updateLastLogin(user.uid);
    if (name && !existing.name) await userRepository.update(user.uid, { name });
    return NextResponse.json({ success: true, created: false });
  } catch (error) {
    console.error("[users/me] profile sync failed:", error);
    return NextResponse.json({ success: false, error: "Could not save profile" }, { status: 500 });
  }
}
