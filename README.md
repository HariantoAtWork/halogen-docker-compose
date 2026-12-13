# Halogen (Docker Compose)

Docker Compose stack for the [Halogen](https://github.com/peonist-ai) flash server on AMD Strix Halo (ROCm-style GPU devices, optional NPU sidecars).

Weights are pulled by a one-shot `model-download` service; `halogen` starts only after that finishes successfully.

## Requirements

- Docker Compose v2
- AMD GPU devices: `/dev/kfd`, `/dev/dri`, and `/dev/accel/accel0` (host `amdxdna`)
- Host XRT NPU plugin at `/opt/xilinx/xrt/lib/libxrt_driver_xdna.so.2`
- `VIDEO_GID` / `RENDER_GID` from the host (works for **NixOS and Alpine** dual-boot):
  - NixOS: `environment.sessionVariables`
  - Alpine: `/etc/shell/gpu-gids.sh`
  - `./dc.sh` falls back to `getent` if unset
- Optional: `HF_TOKEN` in `.env` if Hugging Face needs auth for the repos you use

```bash
docker compose up -d          # needs VIDEO_GID/RENDER_GID in the environment
./dc.sh up                    # exports them if missing, then waits until ready
```

Alpine NPU kernel notes: `host/ALPINE-STRIX-HALO.md`.

## Quick start

Compose templates and `.env` are not committed (see `.gitignore`). Initialise once after clone:

```bash
./dc.sh init
# edit .env if you want another model set (default is peonist Qwen4 HT4)
./dc.sh up
# or: docker compose up -d
```

First start can take a while (Hub download + checkpoint load). `./dc.sh up` waits until the API answers on port `8731`.

Interactive profile picker (writes `.env`, optional download + restart):

```bash
./dc.sh halo
```

Optional Tailscale/tsdproxy override:

```bash
./dc.sh init:override
```

## Model sets

Exactly **one** profile block in `.env` should be active (see `.env.example`). Prefer `./dc.sh halo` over hand-editing.

| Set | Description |
|-----|-------------|
| **A** | peonist Qwen4-35B-A3B HT4 (default; native **1M**, FP8G table + drafter-v2) |
| **B** | peonist Qwen3.8 Flash Next stock v2 (native 262k) |
| **C** | peonist Qwen3.8 HT43 (smaller; native 262k) |
| **D** | Quat Qwen4 HT4 abliterated (**IQ4_NL** + embedded MTP 1207; native **1M**) |
| **E** | Quat3rnion Flash-Next v2 abliterated (+ peonist companions; native 262k) |
| **F** | Quat3rnion Flash-Next HT43 abliterated (experimental; native 262k) |

Each profile owns its native `HALOGEN_CTX`; `./dc.sh halo` never enables YaRN. Quat Qwen4 also sets `HALOGEN_NGRAM_TABLE` (IQ4_NL) and `HALOGEN_CK_OVERLAY=none`. Qwen4 vision uses `HALOGEN_VISION_TOWER=1`. Qwen3.8 still uses a `/models/…-vision.hgn` path. Rows size the KV pool as N × that profile's native context.

To switch by hand: comment out the active block, uncomment another, then:

```bash
./dc.sh download && ./dc.sh restart
# or: docker compose up -d --force-recreate
```

## Commands (`./dc.sh`)

| Command | What it does |
|---------|----------------|
| `init` | Copy `.env` + `docker-compose.yml` from examples; build the downloader |
| `init:override` | Copy `docker-compose.override.yml` (tsdproxy) |
| `up` | Start stack (download first, then halogen); wait until ready |
| `download` | Fetch weights only (idempotent) |
| `restart` | Recreate halogen (e.g. after an `.env` set switch) |
| `logs` | Tail logs (default: halogen) |
| `ps` | List containers |
| `down` | Stop the stack |
| `build` | Build images (default: model-download) |
| `config` | Print merged Compose config |
| `halo` | Interactive profile / vision / rows / slots picker |

Plain Compose works too: `docker compose up -d` runs `model-download`, then starts `halogen`.

## Notes

- Weights live in `./models/` (gitignored). Re-runs of the downloader skip files that are already present.
- NPU sidecars are controlled by `HALOGEN_NPU_MODELS` (empty = Flash only). With `HALOGEN_DOWNLOAD` set, stock NPU pieces can still fetch on first server start.
- **NPU tool-calling chat:** add LiquidAI `LFM3-1.7B` via `LiquidAI/LFM3-1.7B|main|into:LFM3-1.7B` in `HF_DOWNLOAD_SPECS`, then include `/models/LFM3-1.7B` and `/models/LFM3-1.7B:fast` in `HALOGEN_NPU_MODELS`. `qwen3.5-2b` stays text-only.
- Default host port: `8731` (`HALOGEN_HOST_PORT`).
