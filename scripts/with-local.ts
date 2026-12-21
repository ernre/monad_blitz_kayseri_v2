// Runs a root pnpm script against the local backup stack instead of Monad testnet.
//   pnpm local:round "iphone 16"      pnpm local:swarm --rounds 3
import { spawn } from "node:child_process";
import { LOCAL_ENV } from "./local-env";

const [script, ...args] = process.argv.slice(2);
if (!script) throw new Error("usage: tsx scripts/with-local.ts <script> [args]");
const child = spawn("pnpm", ["-s", script, ...args], { env: { ...process.env, ...LOCAL_ENV }, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
