import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await files(path));
    else if (entry.isFile() && entry.name.endsWith(".js")) result.push(path);
  }
  return result;
}

const scripts = await files("functions");
for (const script of scripts) {
  const checked = spawnSync(process.execPath, ["--check", script], { stdio: "inherit" });
  if (checked.status !== 0) process.exit(checked.status || 1);
}
console.log(`Syntax checked ${scripts.length} Pages Function modules.`);
