// Proxy to the buyer agent's local API (agents/buyer/src/api.ts, 127.0.0.1 only). The browser's voice
// tool calls this; the result is informational only: all verification happens in the contract.
import { NextResponse } from "next/server";
import "@/lib/config"; // loads the root .env

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { query?: unknown };
  const query = typeof body.query === "string" ? body.query.trim().slice(0, 200) : "";
  if (!query) return NextResponse.json({ error: "query is required" }, { status: 400 });

  const port = Number(process.env.BUYER_API_PORT || 4000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/round`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query }),
      cache: "no-store",
      signal: AbortSignal.timeout(55_000), // the voice tool waits up to 60 s
    });
    return NextResponse.json(await res.json(), { status: res.status });
  } catch {
    return NextResponse.json({ error: "buyer agent is not running (start it with pnpm buyer:api)" }, { status: 503 });
  }
}
