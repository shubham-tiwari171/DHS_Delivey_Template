import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "..");
const backendDir = path.resolve(frontendDir, "..", "backend");

const children = [];
let shuttingDown = false;

function spawnProc(name, cmd, args, cwd) {
  const child = spawn(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, FORCE_COLOR: "1" },
  });
  child.on("exit", (code) => {
    if (!shuttingDown && name === "BACKEND" && code !== 0) {
      console.warn(`[${name}] exited with code ${code}. Frontend stays running.`);
    }
  });
  children.push(child);
  return child;
}

// Start backend automatically if backend/package.json exists
if (fs.existsSync(path.join(backendDir, "package.json"))) {
  const envFile = path.join(backendDir, ".env");
  const envExample = path.join(backendDir, ".env.example");
  if (!fs.existsSync(envFile) && fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envFile);
    console.log("[AUTO-START] Created backend/.env from .env.example");
  }
  const hasNodeModules = fs.existsSync(path.join(backendDir, "node_modules"));
  if (hasNodeModules) {
    console.log("[AUTO-START] Starting backend server...");
    spawnProc("BACKEND", "npm", ["run", "dev"], backendDir);
  } else {
    console.warn("[AUTO-START] backend/node_modules missing. Run `npm run install:all` from root once.");
  }
}

// Start Vite frontend
const viteBin = path.join(
  frontendDir,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "vite.cmd" : "vite"
);
const viteArgs = ["--host"];
if (fs.existsSync(viteBin)) {
  spawnProc("FRONTEND", viteBin, viteArgs, frontendDir);
} else {
  spawnProc("FRONTEND", "npx", ["vite", ...viteArgs], frontendDir);
}

function cleanup() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const ch of children) {
    try {
      ch.kill("SIGINT");
    } catch {}
  }
  process.exit(0);
}

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
