// Starts the three demo sellers (ports 4001-4003). Seller LIE_SELLER (from .env, default 3) lies.
//   pnpm sellers
import { spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import "./config"; // loads the root .env

const lieSeller = Number(process.env.LIE_SELLER ?? "3");
const server = resolve(import.meta.dirname, "server.ts");
const children: ChildProcess[] = [];

for (const index of [1, 2, 3]) {
  const child = spawn(process.execPath, ["--import", "tsx", server], {
    env: { ...process.env, SELLER_INDEX: String(index), LIE: String(index === lieSeller), EXIT_WITH_PARENT: "1" },
    // stdin stays open as a lifeline: when this launcher dies (even SIGKILL), the pipe closes and the child exits.
    stdio: ["pipe", "pipe", "pipe"],
  });
  const tag = `[seller ${index}] `;
  const relay = (out: NodeJS.WriteStream) => (chunk: Buffer) => {
    for (const line of chunk.toString().split("\n")) if (line) out.write(tag + line + "\n");
  };
  child.stdout?.on("data", relay(process.stdout));
  child.stderr?.on("data", relay(process.stderr));
  child.on("exit", (code) => {
    console.log(`${tag}exited (${code})`);
    shutdown(code ?? 1);
  });
  children.push(child);
}

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
