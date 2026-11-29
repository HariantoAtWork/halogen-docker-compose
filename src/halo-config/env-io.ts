import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Trained / native context ceiling for Qwen3.8-Flash-Next. */
export const NATIVE_CTX = 262144;

export type ProfileId =
  | "PEONIST_V2"
  | "PEONIST_HT43"
  | "QUAT_V2"
  | "QUAT_HT43";

export type ContextId = "262k" | "512k" | "1M";

export type HaloConfig = {
  profile: ProfileId;
  vision: boolean;
  context: ContextId;
  /**
   * Shared KV pool as N × native 262k positions (HALOGEN_KV_POOL_POSITIONS).
   * Slots (HALOGEN_KV_SLOTS) are admission concurrency; default 4.
   */
  rows: number;
  slots: number;
};

export type ContextPreset = {
  id: ContextId;
  label: string;
  ctx: number;
  ropeYarn: string;
};

export const CONTEXT_PRESETS: Record<ContextId, ContextPreset> = {
  "262k": {
    id: "262k",
    label: "262k native",
    ctx: NATIVE_CTX,
    ropeYarn: "1",
  },
  "512k": {
    id: "512k",
    label: "512k (YaRN ×2)",
    ctx: NATIVE_CTX * 2,
    ropeYarn: "2",
  },
  "1M": {
    id: "1M",
    label: "1M (YaRN ×4)",
    ctx: NATIVE_CTX * 4,
    ropeYarn: "4",
  },
};

const PEONIST_REPO = "peonist-ai/halogen-qwen3.8-flash-next";
const QUAT_REPO = "Quat3rnion/halogen-qwen3.8-flash-next-v2-abliterated";
/** Pinned peonist companions used beside Quat3rnion trunks. */
const QUAT_NGRAM_REV = "5cc17cea1a10b502b4a5db41d8d2b1a0f22dba26";
const QUAT_VISION_REV = "e053f488b120b99ed2525e6ac99f68c51b3b6179";
const LFM3_SPEC = "LiquidAI/LFM3-1.7B|main|into:LFM3-1.7B";
const VISION_FILE = "qwen38-flash-next-vision.hgn";
const VISION_PATH = `/models/${VISION_FILE}`;

export type ProfileDef = {
  id: ProfileId;
  label: string;
  download: string;
  checkpoint: string;
  modelId: string;
  /** Spec lines without trailing newline; vision line may be omitted. */
  specs: (vision: boolean) => string[];
};

export const PROFILES: Record<ProfileId, ProfileDef> = {
  PEONIST_V2: {
    id: "PEONIST_V2",
    label: "peonist stock v2",
    download: PEONIST_REPO,
    checkpoint: "/models/qwen38-flash-next-v2.hgn",
    modelId: "halogen-v2",
    specs: (vision) => [
      `${PEONIST_REPO}|main|qwen38-flash-next-v2.hgn`,
      `${PEONIST_REPO}|main|qwen38-flash-next-ngram.hgn`,
      ...(vision ? [`${PEONIST_REPO}|main|${VISION_FILE}`] : []),
      `${PEONIST_REPO}|main|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  PEONIST_HT43: {
    id: "PEONIST_HT43",
    label: "peonist stock HT43",
    download: PEONIST_REPO,
    checkpoint: "/models/qwen38-flash-next-ht43.hgn",
    modelId: "halogen-ht43",
    specs: (vision) => [
      `${PEONIST_REPO}|main|qwen38-flash-next-ht43.hgn`,
      `${PEONIST_REPO}|main|qwen38-flash-next-ngram.hgn`,
      ...(vision ? [`${PEONIST_REPO}|main|${VISION_FILE}`] : []),
      `${PEONIST_REPO}|main|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  QUAT_V2: {
    id: "QUAT_V2",
    label: "Quat3rnion v2 abliterated",
    download: QUAT_REPO,
    checkpoint: "/models/qwen38-flash-next-v2-abliterated.hgn",
    modelId: "halogen-v2-abliterated",
    specs: (vision) => [
      `${QUAT_REPO}|main|qwen38-flash-next-v2-abliterated.hgn`,
      `${PEONIST_REPO}|${QUAT_NGRAM_REV}|qwen38-flash-next-ngram.hgn`,
      ...(vision
        ? [`${PEONIST_REPO}|${QUAT_VISION_REV}|${VISION_FILE}`]
        : []),
      `${PEONIST_REPO}|${QUAT_VISION_REV}|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  QUAT_HT43: {
    id: "QUAT_HT43",
    label: "Quat3rnion HT43 abliterated",
    download: QUAT_REPO,
    checkpoint: "/models/qwen38-flash-next-ht43-abliterated.hgn",
    modelId: "halogen-ht43-abliterated",
    specs: (vision) => [
      `${QUAT_REPO}|main|qwen38-flash-next-ht43-abliterated.hgn`,
      `${PEONIST_REPO}|${QUAT_NGRAM_REV}|qwen38-flash-next-ngram.hgn`,
      ...(vision
        ? [`${PEONIST_REPO}|${QUAT_VISION_REV}|${VISION_FILE}`]
        : []),
      `${PEONIST_REPO}|${QUAT_VISION_REV}|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
};

export const PROFILE_ORDER: ProfileId[] = [
  "PEONIST_V2",
  "PEONIST_HT43",
  "QUAT_V2",
  "QUAT_HT43",
];

export function getProfile(id: ProfileId): ProfileDef {
  return PROFILES[id];
}

export function profileFromCheckpoint(checkpoint: string): ProfileId {
  const base = checkpoint.split("/").pop() ?? checkpoint;
  if (base.includes("ht43-abliterated")) return "QUAT_HT43";
  if (base.includes("v2-abliterated") || base.includes("abliterated")) {
    return "QUAT_V2";
  }
  if (base.includes("ht43")) return "PEONIST_HT43";
  if (base.includes("v2") || base.includes("flash-next")) return "PEONIST_V2";
  return "PEONIST_V2";
}

export function contextIdFromCtx(ctx: number): ContextId {
  if (ctx >= NATIVE_CTX * 4) return "1M";
  if (ctx >= NATIVE_CTX * 2) return "512k";
  return "262k";
}

/** Pool positions → row count (nearest whole native contexts, min 1). */
export function rowsFromPool(pool: number): number {
  if (!Number.isFinite(pool) || pool <= 0) return 2;
  return Math.max(1, Math.round(pool / NATIVE_CTX));
}

export function poolFromRows(rows: number): number {
  return Math.max(1, rows) * NATIVE_CTX;
}

/** Suggest slots when rows change: at least 4, never above 16. */
export function suggestedSlots(rows: number): number {
  return Math.min(16, Math.max(4, rows));
}

function getActiveValue(text: string, key: string): string {
  const re = new RegExp(`^${key}=(.*)$`, "m");
  for (const line of text.split("\n")) {
    if (line.startsWith("#")) continue;
    const m = line.match(re);
    if (m) return m[1]!.trim();
  }
  return "";
}

function setActiveValue(text: string, key: string, value: string): string {
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(text)) {
    return text.replace(re, `${key}=${value}`);
  }
  // Append near context keys if present; else end of file.
  const ctxIdx = text.search(/^HALOGEN_CTX=/m);
  if (ctxIdx >= 0) {
    return `${text.slice(0, ctxIdx)}${key}=${value}\n${text.slice(ctxIdx)}`;
  }
  return `${text.replace(/\n*$/, "\n")}${key}=${value}\n`;
}

/** Replace the active (uncommented) HF_DOWNLOAD_SPECS="…" block. */
function setDownloadSpecs(text: string, lines: string[]): string {
  const body = lines.join("\n");
  const block = `HF_DOWNLOAD_SPECS="\n${body}\n"`;
  const re = /^HF_DOWNLOAD_SPECS="[\s\S]*?"/gm;
  for (const match of text.matchAll(re)) {
    const start = match.index ?? 0;
    return `${text.slice(0, start)}${block}${text.slice(start + match[0].length)}`;
  }
  const insertAt = text.search(/^HALOGEN_DOWNLOAD=/m);
  if (insertAt >= 0) {
    return `${text.slice(0, insertAt)}${block}\n${text.slice(insertAt)}`;
  }
  return `${text.replace(/\n*$/, "\n")}${block}\n`;
}

export function parseHaloConfig(envText: string): HaloConfig {
  const checkpoint = getActiveValue(envText, "HALOGEN_CHECKPOINT");
  const visionTower = getActiveValue(envText, "HALOGEN_VISION_TOWER");
  const ctxRaw = Number(getActiveValue(envText, "HALOGEN_CTX")) || NATIVE_CTX;
  const poolRaw = Number(getActiveValue(envText, "HALOGEN_KV_POOL_POSITIONS"));
  const slotsRaw = Number(getActiveValue(envText, "HALOGEN_KV_SLOTS"));
  const rows = rowsFromPool(
    Number.isFinite(poolRaw) && poolRaw > 0 ? poolRaw : NATIVE_CTX * 2,
  );
  const slots =
    Number.isFinite(slotsRaw) && slotsRaw >= 1 ? Math.min(64, slotsRaw) : 4;
  return {
    profile: profileFromCheckpoint(checkpoint),
    vision: Boolean(visionTower && visionTower.length > 0),
    context: contextIdFromCtx(ctxRaw),
    rows,
    slots,
  };
}

export async function readEnvFile(root: string): Promise<string> {
  return readFile(join(root, ".env"), "utf8");
}

export async function writeHaloConfig(
  root: string,
  cfg: HaloConfig,
): Promise<void> {
  const path = join(root, ".env");
  let text = await readFile(path, "utf8");
  const profile = getProfile(cfg.profile);
  const preset = CONTEXT_PRESETS[cfg.context];
  const specs = profile.specs(cfg.vision);

  text = setDownloadSpecs(text, specs);
  text = setActiveValue(text, "HALOGEN_DOWNLOAD", profile.download);
  text = setActiveValue(text, "HALOGEN_CHECKPOINT", profile.checkpoint);
  text = setActiveValue(
    text,
    "HALOGEN_VISION_TOWER",
    cfg.vision ? VISION_PATH : "",
  );
  text = setActiveValue(text, "HALOGEN_MODEL_ID", profile.modelId);
  text = setActiveValue(text, "HALOGEN_CTX", String(preset.ctx));
  text = setActiveValue(text, "HALOGEN_ROPE_YARN", preset.ropeYarn);
  text = setActiveValue(
    text,
    "HALOGEN_KV_POOL_POSITIONS",
    String(poolFromRows(cfg.rows)),
  );
  text = setActiveValue(text, "HALOGEN_KV_SLOTS", String(cfg.slots));

  await writeFile(path, text, "utf8");
}

export function summaryLine(cfg: HaloConfig): string {
  const profile = getProfile(cfg.profile);
  const preset = CONTEXT_PRESETS[cfg.context];
  const pool = poolFromRows(cfg.rows);
  return `${profile.label} · vision ${cfg.vision ? "on" : "off"} · ${preset.label} · ${cfg.rows}×262k pool (${pool}) · slots ${cfg.slots}`;
}
