import { NextRequest, NextResponse, after } from "next/server";
import {
  extractLeadgenChanges,
  getMetaConfig,
  processMetaLeadEvent,
  recordMetaLeadEvents,
  verifyMetaSignature,
} from "@/lib/meta/lead-ads";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/webhooks/meta-leads
 * One-time handshake when the webhook is added in the Meta App dashboard.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const { verifyToken } = getMetaConfig();
  if (
    verifyToken &&
    params.get("hub.mode") === "subscribe" &&
    params.get("hub.verify_token") === verifyToken
  ) {
    return new NextResponse(params.get("hub.challenge") ?? "", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/**
 * POST /api/webhooks/meta-leads
 * Meta sends `leadgen` changes here for every Facebook / Instagram lead form
 * submission. We verify the signature, store the event, answer 200 straight
 * away (Meta retries slow or failed deliveries) and process after responding.
 */
export async function POST(req: NextRequest) {
  const { appSecret } = getMetaConfig();
  if (!appSecret) {
    console.error("[meta-leads] META_APP_SECRET is not set");
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }

  const rawBody = await req.text();
  if (!verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"), appSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const changes = extractLeadgenChanges(payload);
  if (changes.length === 0) return NextResponse.json({ received: 0 });

  try {
    await recordMetaLeadEvents(changes, "webhook");
  } catch (err) {
    // Non-200 makes Meta retry the delivery later.
    console.error("[meta-leads] could not store events:", err);
    return NextResponse.json({ error: "Storage failed" }, { status: 500 });
  }

  after(async () => {
    for (const change of changes) {
      await processMetaLeadEvent(change.leadgen_id);
    }
  });

  return NextResponse.json({ received: changes.length });
}
