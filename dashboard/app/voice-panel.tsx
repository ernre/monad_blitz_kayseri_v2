"use client";

import { useCallback, useState } from "react";
import { ConversationProvider, useConversation } from "@elevenlabs/react";

/** Must match the tool name created by `pnpm voice:setup` (scripts/voice-setup.ts). */
const TOOL_NAME = "get_verified_price";

type RoundSummary = {
  product: string;
  site: string;
  verifiedPrice: string;
  sellersAsked: number;
  sellersAgreed: number;
  slashed: { seller: string; amount: string; deviationPercent: string }[];
  compensation: string;
  tx: string;
  explorerUrl?: string;
  finalityMs: number;
};

export function VoicePanel() {
  return (
    <ConversationProvider>
      <Voice />
    </ConversationProvider>
  );
}

function Voice() {
  const [lines, setLines] = useState<{ who: "user" | "ai" | "tool"; text: string }[]>([]);
  const [last, setLast] = useState<RoundSummary | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const push = (who: "user" | "ai" | "tool", text: string) => setLines((l) => [...l.slice(-7), { who, text }]);

  // The agent calls this and waits for the string we return (expects_response: true).
  const getVerifiedPrice = useCallback(async ({ query }: { query?: string }) => {
    push("tool", `${TOOL_NAME}("${query ?? ""}")`);
    try {
      const res = await fetch("/api/round", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const json = (await res.json()) as RoundSummary & { error?: string };
      if (!res.ok || json.error) return `HATA: ${json.error ?? `HTTP ${res.status}`}`;
      setLast(json);
      return JSON.stringify(json);
    } catch (err) {
      return `HATA: ${err instanceof Error ? err.message : String(err)}`;
    }
  }, []);

  const conversation = useConversation({
    clientTools: { [TOOL_NAME]: getVerifiedPrice },
    onMessage: (m) => push(m.source === "user" ? "user" : "ai", m.message),
    onError: (message) => setProblem(String(message)),
  });

  const start = async () => {
    setProblem(null);
    const res = await fetch("/api/voice/signed-url", { cache: "no-store" });
    const json = (await res.json()) as { signedUrl?: string; error?: string };
    if (!json.signedUrl) {
      setProblem(json.error ?? "could not get a signed URL");
      return;
    }
    conversation.startSession({ signedUrl: json.signedUrl });
  };

  const live = conversation.status === "connected" || conversation.status === "connecting";
  return (
    <section className="card voice">
      <div className="voice-head">
        <h2>Ask by voice (Türkçe)</h2>
        <span className="muted">
          {conversation.status}
          {conversation.status === "connected" && ` · ${conversation.isSpeaking ? "speaking" : "listening"}`}
        </span>
      </div>
      <button className={`voice-btn${live ? " live" : ""}`} onClick={live ? conversation.endSession : start}>
        {live ? "■ Stop" : "🎙 Start talking"}
      </button>
      <p className="muted">Try: “Trendyol&apos;da iPhone 16 kaç para?” or “PS5 fiyatı ne?”</p>
      {problem && <p className="voice-problem">{problem}</p>}
      {lines.length > 0 && (
        <div className="voice-log">
          {lines.map((l, i) => (
            <div key={i} className={`voice-line voice-${l.who}`}>
              <span className="voice-who">{l.who === "user" ? "you" : l.who === "ai" ? "agent" : "tool"}</span> {l.text}
            </div>
          ))}
        </div>
      )}
      {last && (
        <div className="voice-result">
          <div>
            <strong>{last.product}</strong> <span className="muted">({last.site})</span>
          </div>
          <div className="voice-price">{last.verifiedPrice}</div>
          <div className="muted">
            verified on-chain · {last.sellersAgreed}/{last.sellersAsked} sellers agreed · {last.finalityMs} ms
            {last.explorerUrl && (
              <>
                {" · "}
                <a href={last.explorerUrl} target="_blank" rel="noreferrer">
                  tx
                </a>
              </>
            )}
          </div>
          {last.slashed.map((s) => (
            <div key={s.seller} className="feed-slashline">
              liar slashed −{s.amount} (off by {s.deviationPercent}%), buyer compensated {last.compensation}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
