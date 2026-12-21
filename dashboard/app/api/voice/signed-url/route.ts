// Signed URL for the private ElevenLabs agent. The API key stays on this server; the URL expires in 15 min.
import { NextResponse } from "next/server";
import "@/lib/config"; // loads the root .env

export const dynamic = "force-dynamic";

export async function GET() {
  const key = process.env.ELEVENLABS_API_KEY;
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  if (!key || !agentId) {
    return NextResponse.json(
      { error: "Voice is not set up: put ELEVENLABS_API_KEY in .env and run pnpm voice:setup." },
      { status: 503 },
    );
  }
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
    { headers: { "xi-api-key": key }, cache: "no-store" },
  );
  if (!res.ok) {
    return NextResponse.json({ error: `ElevenLabs returned HTTP ${res.status}` }, { status: 502 });
  }
  const { signed_url } = (await res.json()) as { signed_url: string };
  return NextResponse.json({ signedUrl: signed_url }, { headers: { "cache-control": "no-store" } });
}
