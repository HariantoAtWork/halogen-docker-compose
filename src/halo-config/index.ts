#!/usr/bin/env bun
/**
 * Halogen Flash profile picker — manages HALOGEN_* / HF_DOWNLOAD_SPECS in .env.
 * Usage: ./dc.sh halo   or: bun run halo
 *
 * Rows = shared KV pool as N × 262k (HALOGEN_KV_POOL_POSITIONS).
 * Slots = conversations generating at once (HALOGEN_KV_SLOTS).
 */
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  CONTEXT_PRESETS,
  getProfile,
  NATIVE_CTX,
  parseHaloConfig,
  poolFromRows,
  PROFILE_ORDER,
  readEnvFile,
  suggestedSlots,
  summaryLine,
  writeHaloConfig,
  type ContextId,
  type HaloConfig,
  type ProfileId,
} from "./env-io.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

async function ask(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
): Promise<string> {
  return (await rl.question(prompt)).trim();
}

async function pickFromList<T extends string>(
  rl: ReturnType<typeof createInterface>,
  title: string,
  items: { id: T; label: string }[],
  current: T,
): Promise<T> {
  console.log(`\n${title}`);
  items.forEach((item, i) => {
    const mark = item.id === current ? " *" : "  ";
    console.log(`${mark}${i + 1}) ${item.label}`);
  });
  const raw = await ask(rl, `Pick 1-${items.length} [current ${current}]: `);
  if (!raw) return current;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > items.length) {
    console.log("Invalid pick — keeping current.");
    return current;
  }
  return items[n - 1]!.id;
}

function printHeader(cfg: HaloConfig): void {
  const profile = getProfile(cfg.profile);
  const preset = CONTEXT_PRESETS[cfg.context];
  const pool = poolFromRows(cfg.rows);
  console.log("");
  console.log("══════════════════════════════════════════");
  console.log("Halogen");
  console.log(`  Profile    ${profile.label}`);
  console.log(`  Vision     ${cfg.vision ? "on" : "off"}`);
  console.log(`  Context    ${preset.label} (ROPE_YARN=${preset.ropeYarn})`);
  console.log(`  Rows       ${cfg.rows} × ${NATIVE_CTX}  (pool ${pool})`);
  console.log(`  Slots      ${cfg.slots} generating at once`);
  console.log(`  Checkpoint ${profile.checkpoint}`);
  console.log("══════════════════════════════════════════");
  console.log("1) Profile");
  console.log("2) Vision");
  console.log("3) Context");
  console.log("4) Rows (KV pool)");
  console.log("5) Slots");
  console.log("6) Write .env");
  console.log("7) Write + apply (download + restart)");
  console.log("q) Quit");
}

function runCmd(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: "inherit",
      shell: false,
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`));
    });
  });
}

async function writeAndApply(cfg: HaloConfig, apply: boolean): Promise<void> {
  await writeHaloConfig(ROOT, cfg);
  console.log(`\nWrote .env  →  ${summaryLine(cfg)}`);
  if (apply) {
    console.log("\n==> Downloading weights for the active set (idempotent)…");
    await runCmd("./dc.sh", ["download"]);
    console.log("\n==> Restarting halogen (checkpoint load can take a few minutes)…");
    await runCmd("./dc.sh", ["restart"]);
  } else {
    console.log("Next: ./dc.sh download && ./dc.sh restart");
  }
}

async function main(): Promise<void> {
  let envText = "";
  try {
    envText = await readEnvFile(ROOT);
  } catch {
    console.error("Missing .env — run: ./dc.sh init");
    process.exit(1);
  }

  let cfg = parseHaloConfig(envText);
  const rl = createInterface({ input, output });

  try {
    while (true) {
      printHeader(cfg);
      const choice = await ask(rl, "> ");

      if (choice === "q" || choice === "Q" || choice === "quit") {
        console.log("Bye.");
        break;
      }

      switch (choice) {
        case "1": {
          const next = await pickFromList(
            rl,
            "Flash checkpoint profile",
            PROFILE_ORDER.map((id) => {
              const p = getProfile(id);
              return {
                id,
                label: `${p.label}  [${p.checkpoint.split("/").pop()}]`,
              };
            }),
            cfg.profile,
          );
          cfg = { ...cfg, profile: next as ProfileId };
          console.log(`Profile → ${getProfile(cfg.profile).label}`);
          break;
        }
        case "2": {
          cfg = { ...cfg, vision: !cfg.vision };
          console.log(`Vision → ${cfg.vision ? "on" : "off"}`);
          break;
        }
        case "3": {
          const ids = Object.keys(CONTEXT_PRESETS) as ContextId[];
          const next = await pickFromList(
            rl,
            "Per-request context (YaRN when past native 262k)",
            ids.map((id) => ({
              id,
              label: `${CONTEXT_PRESETS[id].label}  [CTX=${CONTEXT_PRESETS[id].ctx}]`,
            })),
            cfg.context,
          );
          cfg = { ...cfg, context: next };
          console.log(`Context → ${CONTEXT_PRESETS[next].label}`);
          break;
        }
        case "4": {
          const presetIds = new Set(["1", "2", "3", "4"]);
          const currentId = presetIds.has(String(cfg.rows))
            ? String(cfg.rows)
            : "custom";
          const next = await pickFromList(
            rl,
            "KV pool rows (HALOGEN_KV_POOL_POSITIONS = rows × 262144)",
            [
              { id: "1", label: "1 × 262k (one full conversation)" },
              { id: "2", label: "2 × 262k (default pool)" },
              { id: "3", label: "3 × 262k" },
              { id: "4", label: "4 × 262k (= 1M pool)" },
              {
                id: "custom",
                label: `custom${currentId === "custom" ? ` (now ${cfg.rows})` : ""}`,
              },
            ],
            currentId,
          );
          let rows = cfg.rows;
          if (next === "custom") {
            const raw = await ask(
              rl,
              `Enter rows (positive integer) [${cfg.rows}]: `,
            );
            if (!raw) break;
            const n = Number(raw);
            if (!Number.isInteger(n) || n < 1) {
              console.log("Invalid — keeping current.");
              break;
            }
            rows = n;
          } else {
            rows = Number(next);
          }
          const slots = suggestedSlots(rows);
          cfg = { ...cfg, rows, slots };
          console.log(
            `Rows → ${rows} (pool ${poolFromRows(rows)}); slots suggested ${slots}`,
          );
          break;
        }
        case "5": {
          const presetIds = new Set(["2", "4", "8", "16"]);
          const currentId = presetIds.has(String(cfg.slots))
            ? String(cfg.slots)
            : "custom";
          const next = await pickFromList(
            rl,
            "Slots — conversations generating at once (HALOGEN_KV_SLOTS)",
            [
              { id: "2", label: "2" },
              { id: "4", label: "4 (default)" },
              { id: "8", label: "8" },
              { id: "16", label: "16" },
              {
                id: "custom",
                label: `custom${currentId === "custom" ? ` (now ${cfg.slots})` : ""}`,
              },
            ],
            currentId,
          );
          if (next === "custom") {
            const raw = await ask(
              rl,
              `Enter slots 1-64 [${cfg.slots}]: `,
            );
            if (!raw) break;
            const n = Number(raw);
            if (!Number.isInteger(n) || n < 1 || n > 64) {
              console.log("Invalid — keeping current.");
              break;
            }
            cfg = { ...cfg, slots: n };
          } else {
            cfg = { ...cfg, slots: Number(next) };
          }
          console.log(`Slots → ${cfg.slots}`);
          break;
        }
        case "6":
          await writeAndApply(cfg, false);
          break;
        case "7":
          await writeAndApply(cfg, true);
          break;
        default:
          console.log("Unknown choice.");
      }
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
