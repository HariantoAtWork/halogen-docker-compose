import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Legacy Flash-Next / Quat native context (also the old picker row unit). */
export const CTX_262K = 262144;
/** Qwen4-35B-A3B native context (no YaRN). */
export const CTX_1M = 1048576;

/** @deprecated Prefer profile.nativeCtx — kept for call sites that mean “262k unit”. */
export const NATIVE_CTX = CTX_262K;

/** Server image that serves Qwen4 HT4 and Qwen3.8 Flash Next. */
export const HALOGEN_IMAGE_TAG = "0.23.4";

export type ProfileId =
  | "PEONIST_QWEN4_HT4"
  | "PEONIST_V2"
  | "PEONIST_HT43"
  | "QUAT_QWEN4_HT4_ABLITERATED"
  | "QUAT_V2"
  | "QUAT_HT43";

export type HaloConfig = {
  profile: ProfileId;
  vision: boolean;
  /**
   * Shared KV pool as N × this profile's nativeCtx (HALOGEN_KV_POOL_POSITIONS).
   * Per-request HALOGEN_CTX is always the profile's native context (no YaRN).
   * Slots (HALOGEN_KV_SLOTS) are admission concurrency; default 4.
   */
  rows: number;
  slots: number;
};

const QWEN4_REPO = "peonist-ai/halogen-qwen4-35b-a3b-ht4";
const QWEN4_ABL_REPO = "Quat3rnion/Qwen4-35B-A3B-abliterated-Halogen";
const PEONIST_REPO = "peonist-ai/halogen-qwen3.8-flash-next";
const QUAT_REPO = "Quat3rnion/halogen-qwen3.8-flash-next-v2-abliterated";
/** Pinned peonist companions used beside Quat3rnion Flash-Next trunks. */
const QUAT_NGRAM_REV = "5cc17cea1a10b502b4a5db41d8d2b1a0f22dba26";
const QUAT_VISION_REV = "e053f488b120b99ed2525e6ac99f68c51b3b6179";
const LFM3_SPEC = "LiquidAI/LFM3-1.7B|main|into:LFM3-1.7B";
const QWEN38_VISION_FILE = "qwen38-flash-next-vision.hgn";
const QWEN4_VISION_FILE = "qwen4-35b-a3b-vision.hgn";
const QWEN4_ABL_CK = "qwen4-35b-a3b-ht4-abliterated-mtp1207.hgn";
const QWEN4_ABL_NGRAM = "qwen4-35b-a3b-iq4nl-ngram.hgn";
/** Stable OpenAI `model` id for clients; checkpoint switches stay behind this alias. */
export const MODEL_ALIAS = "halogen";

export type ProfileDef = {
  id: ProfileId;
  label: string;
  download: string;
  checkpoint: string;
  /** Per-request context ceiling for this checkpoint (native; picker never applies YaRN). */
  nativeCtx: number;
  /**
   * Value for HALOGEN_VISION_TOWER when vision is on.
   * Qwen3.8 uses a path; Qwen4 uses the flag `1` (tower file beside checkpoint).
   */
  visionEnv: string;
  /**
   * Explicit n-gram table path, or empty to let the server auto-pick beside the checkpoint.
   * Quat Qwen4 uses the IQ4_NL table (not the default FP8G sibling name).
   */
  ngramTable: string;
  /**
   * Draft-head overlay: empty = server default; `none` = embedded MTP only
   * (Quat Qwen4 recommended — avoids picking up a Peonist drafter-v2 in ./models).
   */
  ckOverlay: string;
  /** Spec lines without trailing newline; vision line may be omitted. */
  specs: (vision: boolean) => string[];
};

export const PROFILES: Record<ProfileId, ProfileDef> = {
  PEONIST_QWEN4_HT4: {
    id: "PEONIST_QWEN4_HT4",
    label: "peonist Qwen4-35B-A3B HT4 (native 1M)",
    download: QWEN4_REPO,
    checkpoint: "/models/qwen4-35b-a3b-ht4.hgn",
    nativeCtx: CTX_1M,
    visionEnv: "1",
    ngramTable: "",
    ckOverlay: "",
    specs: (vision) => [
      `${QWEN4_REPO}|main|qwen4-35b-a3b-ht4.hgn`,
      `${QWEN4_REPO}|main|qwen4-35b-a3b-ht4-ngram.hgn`,
      `${QWEN4_REPO}|main|qwen4-35b-a3b-drafter-v2.hgn`,
      ...(vision ? [`${QWEN4_REPO}|main|${QWEN4_VISION_FILE}`] : []),
      `${QWEN4_REPO}|main|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  PEONIST_V2: {
    id: "PEONIST_V2",
    label: "peonist stock v2 (native 262k)",
    download: PEONIST_REPO,
    checkpoint: "/models/qwen38-flash-next-v2.hgn",
    nativeCtx: CTX_262K,
    visionEnv: `/models/${QWEN38_VISION_FILE}`,
    ngramTable: "",
    ckOverlay: "",
    specs: (vision) => [
      `${PEONIST_REPO}|main|qwen38-flash-next-v2.hgn`,
      `${PEONIST_REPO}|main|qwen38-flash-next-ngram.hgn`,
      ...(vision ? [`${PEONIST_REPO}|main|${QWEN38_VISION_FILE}`] : []),
      `${PEONIST_REPO}|main|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  PEONIST_HT43: {
    id: "PEONIST_HT43",
    label: "peonist stock HT43 (native 262k)",
    download: PEONIST_REPO,
    checkpoint: "/models/qwen38-flash-next-ht43.hgn",
    nativeCtx: CTX_262K,
    visionEnv: `/models/${QWEN38_VISION_FILE}`,
    ngramTable: "",
    ckOverlay: "",
    specs: (vision) => [
      `${PEONIST_REPO}|main|qwen38-flash-next-ht43.hgn`,
      `${PEONIST_REPO}|main|qwen38-flash-next-ngram.hgn`,
      ...(vision ? [`${PEONIST_REPO}|main|${QWEN38_VISION_FILE}`] : []),
      `${PEONIST_REPO}|main|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  QUAT_QWEN4_HT4_ABLITERATED: {
    id: "QUAT_QWEN4_HT4_ABLITERATED",
    label: "Quat Qwen4 HT4 abliterated IQ4_NL+MTP (native 1M)",
    download: QWEN4_ABL_REPO,
    checkpoint: `/models/${QWEN4_ABL_CK}`,
    nativeCtx: CTX_1M,
    visionEnv: "1",
    // Recommended Quat pack: IQ4_NL table + embedded MTP 1207 (no overlay head).
    ngramTable: `/models/${QWEN4_ABL_NGRAM}`,
    ckOverlay: "none",
    specs: (vision) => [
      `${QWEN4_ABL_REPO}|main|${QWEN4_ABL_CK}`,
      `${QWEN4_ABL_REPO}|main|${QWEN4_ABL_NGRAM}`,
      ...(vision ? [`${QWEN4_ABL_REPO}|main|${QWEN4_VISION_FILE}`] : []),
      `${QWEN4_ABL_REPO}|main|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  QUAT_V2: {
    id: "QUAT_V2",
    label: "Quat3rnion v2 abliterated (native 262k)",
    download: QUAT_REPO,
    checkpoint: "/models/qwen38-flash-next-v2-abliterated.hgn",
    nativeCtx: CTX_262K,
    visionEnv: `/models/${QWEN38_VISION_FILE}`,
    ngramTable: "",
    ckOverlay: "",
    specs: (vision) => [
      `${QUAT_REPO}|main|qwen38-flash-next-v2-abliterated.hgn`,
      `${PEONIST_REPO}|${QUAT_NGRAM_REV}|qwen38-flash-next-ngram.hgn`,
      ...(vision
        ? [`${PEONIST_REPO}|${QUAT_VISION_REV}|${QWEN38_VISION_FILE}`]
        : []),
      `${PEONIST_REPO}|${QUAT_VISION_REV}|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
  QUAT_HT43: {
    id: "QUAT_HT43",
    label: "Quat3rnion HT43 abliterated (native 262k)",
    download: QUAT_REPO,
    checkpoint: "/models/qwen38-flash-next-ht43-abliterated.hgn",
    nativeCtx: CTX_262K,
    visionEnv: `/models/${QWEN38_VISION_FILE}`,
    ngramTable: "",
    ckOverlay: "",
    specs: (vision) => [
      `${QUAT_REPO}|main|qwen38-flash-next-ht43-abliterated.hgn`,
      `${PEONIST_REPO}|${QUAT_NGRAM_REV}|qwen38-flash-next-ngram.hgn`,
      ...(vision
        ? [`${PEONIST_REPO}|${QUAT_VISION_REV}|${QWEN38_VISION_FILE}`]
        : []),
      `${PEONIST_REPO}|${QUAT_VISION_REV}|include:tokenizer/*`,
      LFM3_SPEC,
    ],
  },
};

export const PROFILE_ORDER: ProfileId[] = [
  "PEONIST_QWEN4_HT4",
  "PEONIST_V2",
  "PEONIST_HT43",
  "QUAT_QWEN4_HT4_ABLITERATED",
  "QUAT_V2",
  "QUAT_HT43",
];

export function getProfile(id: ProfileId): ProfileDef {
  return PROFILES[id];
}

export function profileFromCheckpoint(checkpoint: string): ProfileId {
  const base = checkpoint.split("/").pop() ?? checkpoint;
  if (
    base.includes("abliterated") &&
    (base.includes("qwen4") ||
      base.includes("35b-a3b") ||
      base.includes("mtp1207"))
  ) {
    return "QUAT_QWEN4_HT4_ABLITERATED";
  }
  if (base.includes("qwen4") || base.includes("35b-a3b")) {
    return "PEONIST_QWEN4_HT4";
  }
  if (base.includes("ht43-abliterated")) return "QUAT_HT43";
  if (base.includes("v2-abliterated") || base.includes("abliterated")) {
    return "QUAT_V2";
  }
  if (base.includes("ht43")) return "PEONIST_HT43";
  if (base.includes("v2") || base.includes("flash-next")) return "PEONIST_V2";
  return "PEONIST_QWEN4_HT4";
}

/** Short label for UI (262144 → 262k, 1048576 → 1M). */
export function formatCtx(n: number): string {
  if (n === CTX_1M) return "1M";
  if (n === CTX_262K) return "262k";
  if (n >= 1_000_000 && n % CTX_1M === 0) return `${n / CTX_1M}M`;
  if (n % CTX_262K === 0) return `${n / CTX_262K}×262k`;
  return String(n);
}

/** Pool positions → row count for a given native context unit (min 1). */
export function rowsFromPool(pool: number, nativeCtx: number = CTX_262K): number {
  const unit = nativeCtx > 0 ? nativeCtx : CTX_262K;
  if (!Number.isFinite(pool) || pool <= 0) return 1;
  return Math.max(1, Math.round(pool / unit));
}

export function poolFromRows(rows: number, nativeCtx: number = CTX_262K): number {
  const unit = nativeCtx > 0 ? nativeCtx : CTX_262K;
  return Math.max(1, rows) * unit;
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
  const profile = profileFromCheckpoint(checkpoint);
  const nativeCtx = getProfile(profile).nativeCtx;
  const poolRaw = Number(getActiveValue(envText, "HALOGEN_KV_POOL_POSITIONS"));
  const slotsRaw = Number(getActiveValue(envText, "HALOGEN_KV_SLOTS"));
  const rows = rowsFromPool(
    Number.isFinite(poolRaw) && poolRaw > 0 ? poolRaw : nativeCtx,
    nativeCtx,
  );
  const slots =
    Number.isFinite(slotsRaw) && slotsRaw >= 1 ? Math.min(64, slotsRaw) : 4;
  return {
    profile,
    vision: Boolean(visionTower && visionTower.length > 0),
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
  const specs = profile.specs(cfg.vision);

  text = setDownloadSpecs(text, specs);
  text = setActiveValue(text, "HALOGEN_IMAGE_TAG", HALOGEN_IMAGE_TAG);
  text = setActiveValue(text, "HALOGEN_DOWNLOAD", profile.download);
  text = setActiveValue(text, "HALOGEN_CHECKPOINT", profile.checkpoint);
  text = setActiveValue(text, "HALOGEN_NGRAM_TABLE", profile.ngramTable);
  text = setActiveValue(text, "HALOGEN_CK_OVERLAY", profile.ckOverlay);
  text = setActiveValue(
    text,
    "HALOGEN_VISION_TOWER",
    cfg.vision ? profile.visionEnv : "",
  );
  text = setActiveValue(text, "HALOGEN_MODEL_ID", MODEL_ALIAS);
  // Profile owns native per-request CTX; picker never enables YaRN.
  text = setActiveValue(text, "HALOGEN_CTX", String(profile.nativeCtx));
  text = setActiveValue(text, "HALOGEN_ROPE_YARN", "");
  text = setActiveValue(
    text,
    "HALOGEN_KV_POOL_POSITIONS",
    String(poolFromRows(cfg.rows, profile.nativeCtx)),
  );
  text = setActiveValue(text, "HALOGEN_KV_SLOTS", String(cfg.slots));

  await writeFile(path, text, "utf8");
}

export function summaryLine(cfg: HaloConfig): string {
  const profile = getProfile(cfg.profile);
  const unit = formatCtx(profile.nativeCtx);
  const pool = poolFromRows(cfg.rows, profile.nativeCtx);
  return `${profile.label} · vision ${cfg.vision ? "on" : "off"} · ${cfg.rows}×${unit} pool (${pool}) · slots ${cfg.slots}`;
}
