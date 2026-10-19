#!/usr/bin/env bun
/**
 * classify.mjs — ask the NPU decider (decider-0.8b) three questions in one
 * forward pass — task_size, domain and needs_tools — then print a routing
 * decision: which model should handle the prompt, or whether to decompose it.
 *
 *   bun classify.mjs "Fix the typo in README"
 *   echo "Refactor auth middleware" | bun classify.mjs
 *   bun classify.mjs --json "Write a poem, then a JS page about bouncing balls"
 *   bun classify.mjs --needs-tools "Rename the auth helper"   # caller declares tools
 *
 * Why needs_tools exists:
 *   qwen3.5-2b runs on the NPU, and halogen's NPU runtime rejects any non-empty
 *   `tools` array ("the NPU's generation model does not call tools"). Only the
 *   GPU checkpoint (qwen3.8-flash-next) can emit tool calls. So a "trivial code"
 *   task is only truly routable to LITE if it is answered as plain text —
 *   otherwise the route would 400 the moment the caller sends `tools`.
 *
 * Sourcing the signal (in priority order):
 *   1. --needs-tools flag          (deterministic; caller knows best)
 *   2. REQUIRE_TOOLS env           (same, for CI / wrapper scripts)
 *   3. decider-0.8b `needs_tools`  (asked in the same forward pass)
 *   If the decider verdict is below CONFIDENCE_THRESHOLD and the route would
 *   land on a tool-less model, escalate to FULL_MODEL rather than risk a 400.
 *
 * Routing table:
 *   code   trivial          -> LITE_MODEL        (FULL_MODEL if tools needed)
 *   code   small+           -> FULL_MODEL
 *   prose  any              -> PROSE_MODEL       (FULL_MODEL if tools needed)
 *   mixed  any              -> DECOMPOSE (split prose part + code part, route each)
 *   other  trivial          -> LITE_MODEL        (FULL_MODEL if tools needed)
 *   other  small+           -> FULL_MODEL
 *   low confidence (p < CONFIDENCE_THRESHOLD) always escalates to FULL_MODEL.
 *
 * Env:
 *   BASE_URL              halogen serve_api base URL  (default http://localhost:8731)
 *   DECIDER_MODEL         decision model id           (default decider-0.8b)
 *   LITE_MODEL            tool-less model for trivial code   (default qwen3.5-2b)
 *   FULL_MODEL            tool-capable model for real work   (default qwen3.8-flash-next)
 *   PROSE_MODEL           tool-less model for prose writing  (default qwen3.5-2b)
 *   REQUIRE_TOOLS         1|true|yes forces needs_tools=true  (default unset)
 *   CONFIDENCE_THRESHOLD  min p to trust a verdict   (default 0.40)
 */

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:8731").replace(/\/$/, "");
const DECIDER = process.env.DECIDER_MODEL ?? "decider-0.8b";
const LITE = process.env.LITE_MODEL ?? "qwen3.5-2b";
const FULL = process.env.FULL_MODEL ?? "qwen3.8-flash-next";
const PROSE = process.env.PROSE_MODEL ?? "qwen3.5-2b";
const THRESHOLD = Number(process.env.CONFIDENCE_THRESHOLD ?? "0.40");

const args = process.argv.slice(2);
const wantJson = args.includes("--json");
const flagNeedsTools = args.includes("--needs-tools");
const positional = args.filter((a) => a !== "--json" && a !== "--needs-tools");

const USAGE =
  'usage: classify.mjs [--json] [--needs-tools] "prompt text"   (or pipe via stdin)';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8").trim();
}

const prompt = positional.join(" ").trim() || (await readStdin());
if (!prompt) {
  console.error(USAGE);
  process.exit(2);
}

const QUESTIONS = {
  task_size: {
    type: "choice",
    instructions: "How large is this coding task?",
    criteria: {
      trivial: "renaming, typos, formatting, commit messages",
      small: "single-function change, small bugfix",
      medium: "multi-file feature or refactor",
      large: "architecture, new subsystem, big migration",
    },
  },
  domain: {
    type: "choice",
    instructions: "What kind of writing does this request need?",
    criteria: {
      code: "programming, scripts, code files",
      prose: "creative or natural-language writing, poems, essays",
      mixed: "both code and prose in one request",
      other: "neither code nor prose",
    },
  },
  needs_tools: {
    type: "choice",
    instructions: "To carry out this request, must the model call tools?",
    criteria: {
      yes: "needs file reads or writes, shell commands, running code, or live data",
      no: "answerable as plain text, with no tool or file access",
    },
  },
};

/** True when the model id cannot execute tool calls (the NPU generate model). */
function isToolless(model) {
  return model === LITE || model === PROSE;
}

/**
 * Resolve whether tools are required, from the strongest available signal.
 * `source` records where the verdict came from so callers can audit a route.
 */
function resolveNeedsTools(toolsAns) {
  if (flagNeedsTools) return { needed: true, source: "flag", confident: true };

  const envRaw = (process.env.REQUIRE_TOOLS ?? "").trim().toLowerCase();
  if (envRaw) {
    const truthy = envRaw === "1" || envRaw === "true" || envRaw === "yes";
    const falsy = envRaw === "0" || envRaw === "false" || envRaw === "no";
    if (truthy || falsy) return { needed: truthy, source: "env", confident: true };
    console.error(`classify.mjs: ignoring unparseable REQUIRE_TOOLS='${envRaw}'`);
  }

  const choice = toolsAns.choice ?? "unknown";
  const p = toolsAns.probabilities?.[choice] ?? 0;
  const confident = p >= THRESHOLD;
  // An unknown/unconfident verdict on a tool-less route is unsafe: assume tools.
  if (choice === "unknown") return { needed: true, source: "decider", confident: false };
  return {
    needed: choice === "yes",
    source: "decider",
    confident,
  };
}

function routeFor(size, domain) {
  if (domain === "mixed") return "DECOMPOSE";
  if (domain === "prose") return PROSE;
  return size === "trivial" ? LITE : FULL; // code, other
}

const res = await fetch(`${BASE_URL}/v1/systemone`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model: DECIDER, state: prompt, questions: QUESTIONS }),
});
if (!res.ok) {
  console.error(`decider error ${res.status}: ${await res.text()}`);
  process.exit(1);
}

const body = await res.json();
const sizeAns = body.answers?.task_size ?? {};
const domAns = body.answers?.domain ?? {};
const toolsAns = body.answers?.needs_tools ?? {};

const size = sizeAns.choice ?? "unknown";
const domain = domAns.choice ?? "unknown";
const sizeP = sizeAns.probabilities?.[size] ?? 0;
const domP = domAns.probabilities?.[domain] ?? 0;
const confident = sizeP >= THRESHOLD && domP >= THRESHOLD;

const needsTools = resolveNeedsTools(toolsAns);
const toolsP = toolsAns.probabilities?.[toolsAns.choice ?? ""] ?? 0;

let route = routeFor(size, domain);

// Escalate a tool-less route when tools are required, or when the size/domain
// verdict is too weak to trust.
let escalated = false;
if (route !== "DECOMPOSE" && isToolless(route) && needsTools.needed) {
  route = FULL;
  escalated = true;
}
if (!confident && route !== "DECOMPOSE" && isToolless(route)) {
  route = FULL;
  escalated = true;
}

const action =
  route === "DECOMPOSE"
    ? needsTools.needed
      ? "split into prose part and code part; the code part needs tools, so route it to " +
        FULL +
        " and the prose part to " +
        PROSE
      : "split into prose part and code part, route each separately"
    : escalated
      ? "single model, send as-is (escalated off a tool-less model)"
      : "single model, send as-is";

const result = {
  prompt,
  task_size: { choice: size, probability: Number(sizeP.toFixed(4)) },
  domain: { choice: domain, probability: Number(domP.toFixed(4)) },
  needs_tools: {
    needed: needsTools.needed,
    source: needsTools.source,
    ...(needsTools.source === "decider"
      ? { probability: Number(toolsP.toFixed(4)) }
      : {}),
  },
  confident,
  route_to: route,
  tool_capable: route === "DECOMPOSE" ? null : !isToolless(route),
  action,
  decider: DECIDER,
};

if (wantJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const probs = (ans) =>
    Object.entries(ans.probabilities ?? {})
      .map(([k, v]) => `  ${k.padEnd(8)} ${(v * 100).toFixed(1)}%`)
      .join("\n");
  console.log(`prompt : ${prompt}`);
  console.log(`size   : ${size} (p=${sizeP.toFixed(3)}${sizeP >= THRESHOLD ? "" : " — low"})`);
  console.log(probs(sizeAns));
  console.log(`domain : ${domain} (p=${domP.toFixed(3)}${domP >= THRESHOLD ? "" : " — low"})`);
  console.log(probs(domAns));
  const toolsLabel = needsTools.needed ? "yes" : "no";
  const toolsNote =
    needsTools.source === "decider"
      ? `p=${toolsP.toFixed(3)}${toolsP >= THRESHOLD ? "" : " — low"}`
      : `from ${needsTools.source}`;
  console.log(`tools  : ${toolsLabel} (${toolsNote})`);
  console.log(`route  : ${route}${route === "DECOMPOSE" ? "" : needsTools.needed ? " [tool-capable]" : " [tool-less]"}`);
  if (route === "DECOMPOSE")
    console.log("note   : split the request; route prose part and code part separately");
}
