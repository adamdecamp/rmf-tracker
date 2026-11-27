// Runs Next.js from the project folder with telemetry hard-disabled (no outbound calls in any mode).
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", RMF_APP_ROOT: root };
const bin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", bin, ...process.argv.slice(2)], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(sig, () => child.kill(sig));
process.on("exit", () => { if (child.exitCode === null) child.kill(); });
