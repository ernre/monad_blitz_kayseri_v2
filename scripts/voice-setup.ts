// Creates (or updates) the Turkish ElevenLabs voice agent and its client tool, then saves
// ELEVENLABS_AGENT_ID in .env. Needs ELEVENLABS_API_KEY in .env (never printed).
//   pnpm voice:setup            # create, or update the agent in ELEVENLABS_AGENT_ID
//   pnpm voice:setup --dry-run  # print the request body only
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { REPO_ROOT } from "@fiyatmuhur/shared/node";

const ENV = resolve(REPO_ROOT, ".env");
loadEnv({ path: ENV, quiet: true });
const API = "https://api.elevenlabs.io/v1/convai";

export const TOOL_NAME = "get_verified_price";

const PROMPT = `Sen FiyatMühür'ün Türkçe sesli asistanısın. Kullanıcı bir ürünün fiyatını sorduğunda ${TOOL_NAME} aracını çağırırsın.

Nasıl çalışır: Araç, alıcı ajan üzerinden üç bağımsız satıcı ajandan imzalı fiyat satın alır (her sorgu x402 ile mikro ödeme), cevapları Monad üzerindeki akıllı sözleşmeye gönderir. Sözleşme imzaları doğrular, medyan fiyatı zincir üstünde hesaplar ve medyandan yüzde 2'den fazla sapan satıcının teminatından yüzde 10'unu keserek alıcıya tazminat olarak öder.

Kurallar:
- Ürün sorulunca, kullanıcının söylediği ürünü olduğu gibi query parametresine yaz ve aracı çağır. Çağırmadan önce kısaca "Üç satıcıya soruyorum, sözleşme doğruluyor" gibi bir şey söyle.
- Fiyatları Türk lirası olarak söyle (araç fiyatı zaten TL olarak verir, örneğin "65.122,49 TL"yi "altmış beş bin yüz yirmi iki lira kırk dokuz kuruş" diye oku).
- "Doğrulanmış fiyat" ifadesini yalnızca aracın verdiği verifiedPrice için kullan; bu zincir üstündeki medyandır.
- Kaç satıcının hemfikir olduğunu söyle (sellersAgreed / sellersAsked).
- slashed listesi boş değilse: bir satıcının yanlış fiyat verdiğini, yüzde kaç saptığını, teminatından kesildiğini ve alıcının ne kadar tazminat aldığını (compensation) söyle. Tazminat test tokeni mUSDC cinsindendir.
- Asla yalan söylemenin "imkansız" olduğunu söyleme; "yalan söylemek pahalıya mal oluyor" de.
- Araç hata dönerse (bilinmeyen ürün gibi) bunu kısaca söyle; bilinen ürünleri öner. Fiyat uydurma.
- Cevapların kısa olsun: en fazla üç cümle.`;

const TOOL = {
  type: "client",
  name: TOOL_NAME,
  description:
    "Satıcı ajanlardan imzalı fiyat satın alır, Monad'daki sözleşmeyle doğrular ve doğrulanmış (zincir üstü medyan) fiyatı döner. Kullanıcı bir ürünün fiyatını sorduğunda çağır.",
  expects_response: true,
  // A round = 3 paid queries + one confirmed transaction: a few seconds; allow margin.
  response_timeout_secs: 60,
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Kullanıcının sorduğu ürün, kendi sözleriyle (ör. 'Trendyol'da iPhone 16 128 GB' veya 'PS5').",
      },
    },
    required: ["query"],
  },
};

function body() {
  const tts: Record<string, string> = { model_id: "eleven_v4_turbo" }; // multilingual; eleven_flash_v2 is English only
  if (process.env.ELEVENLABS_VOICE_ID) tts.voice_id = process.env.ELEVENLABS_VOICE_ID;
  return {
    name: "FiyatMühür sesli asistan",
    conversation_config: {
      agent: {
        first_message: "Merhaba! Hangi ürünün doğrulanmış fiyatını öğrenmek istersiniz?",
        language: "tr",
        prompt: { prompt: PROMPT, tools: [TOOL] },
      },
      tts,
    },
  };
}

function saveAgentId(id: string) {
  let env = readFileSync(ENV, "utf8");
  const line = `ELEVENLABS_AGENT_ID=${id}`;
  env = /^ELEVENLABS_AGENT_ID=.*$/m.test(env) ? env.replace(/^ELEVENLABS_AGENT_ID=.*$/m, line) : `${env.trimEnd()}\n${line}\n`;
  writeFileSync(ENV, env);
  chmodSync(ENV, 0o600);
}

async function call(method: "POST" | "PATCH", path: string, key: string, payload: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 600)}`);
  return JSON.parse(text) as { agent_id?: string };
}

if (process.argv.includes("--dry-run")) {
  console.log(JSON.stringify(body(), null, 2));
  process.exit(0);
}

const key = process.env.ELEVENLABS_API_KEY;
if (!key) {
  console.error("ELEVENLABS_API_KEY is empty in .env. Paste your key there (not in chat), then run again.");
  process.exit(1);
}
const existing = process.env.ELEVENLABS_AGENT_ID;
if (existing) {
  await call("PATCH", `/agents/${existing}`, key, body());
  console.log(`updated agent ${existing}`);
} else {
  const { agent_id } = await call("POST", "/agents/create", key, body());
  if (!agent_id) throw new Error("no agent_id in the response");
  saveAgentId(agent_id);
  console.log(`created agent ${agent_id} (saved as ELEVENLABS_AGENT_ID in .env)`);
}
