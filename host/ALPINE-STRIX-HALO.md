# Alpine host notes — Strix Halo + Halogen

Shared compose under `/docker/halogen` is dual-boot safe with NixOS: same
`docker-compose.yml`, with `group_add: ${VIDEO_GID}` / `${RENDER_GID}` from
the host (Alpine: `/etc/shell/gpu-gids.sh`; NixOS: sessionVariables). Each OS
keeps its own `/opt/xilinx` on its rootfs.

## Verified on this machine

- **Flash / ROCm (GPU)** works on stock Alpine `linux-stable 7.1.5` with `/dev/kfd` + `/dev/dri`.
- **NPU (`amdxdna` → `/dev/accel/accel0`)** needs a kernel with `CONFIG_DRM_ACCEL=y` and `CONFIG_DRM_ACCEL_AMDXDNA=m`. Stock Alpine configs leave `DRM_ACCEL` off. NixOS `linuxPackages_latest` already has this.

## What was installed on Alpine

| Piece | Location |
|-------|----------|
| XRT + NPU plugin (from NixOS) | `/opt/xilinx/xrt/lib/libxrt_driver_xdna.so.2` |
| udev (kfd/render/accel) | `/etc/udev/rules.d/70-amdgpu-ciru.rules` |
| TTM / amdgpu options (NixOS parity) | `/etc/modprobe.d/amdgpu-strix-halo.conf` |
| Autoload NPU after accel boot | `/etc/modules-load.d/amdxdna.conf` |
| Custom kernel | `/boot/vmlinuz-7.3.0-accel`, `initramfs-7.3.0-accel`, modules under `/lib/modules/7.3.0-accel` |
| Reinstall helper | `/usr/local/sbin/install-linux-7.3-accel.sh` |
| Build tree | `/usr/src/build-7.3-accel` (from `/usr/src/linux-7.3`) |

## Boot

GRUB (NixOS-managed on the ESP) entry **0** is now:

`Alpine Edge 7.3.0-accel (DRM_ACCEL + amdxdna)`

After reboot:

```sh
uname -r   # expect 7.3.0-accel
ls /dev/accel/accel0
cd /docker/halogen && docker compose up -d   # or: ./dc.sh restart
```
