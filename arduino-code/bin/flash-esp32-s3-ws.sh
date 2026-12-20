#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SKETCH_PATH="$ROOT_DIR/arduino-code/esp32-camera/ESP32_CameraServer_WS/ESP32_CameraServer_WS.ino"
DEFAULT_PORT="/dev/ttyACM0"
FQBN="esp32:esp32:esp32s3:FlashSize=8M,PartitionScheme=default_8MB,PSRAM=opi,CDCOnBoot=cdc"

resolve_arduino_cli() {
  if [[ -x "${HOME}/mymachine/bin/arduino-cli" ]]; then
    printf '%s\n' "${HOME}/mymachine/bin/arduino-cli"
    return
  fi
  if command -v arduino-cli >/dev/null 2>&1; then
    command -v arduino-cli
    return
  fi
  if [[ -x "$ROOT_DIR/arduino-code/arduino-uno/bin/arduino-cli" ]]; then
    printf '%s\n' "$ROOT_DIR/arduino-code/arduino-uno/bin/arduino-cli"
    return
  fi
  printf 'Could not find arduino-cli in ~/mymachine/bin, PATH, or arduino-code/arduino-uno/bin.\n' >&2
  exit 1
}

usage() {
  cat <<'EOF'
Usage: flash-esp32-s3-ws.sh [port]

Compiles and uploads the Tier 3 WS ESP32-S3 camera firmware.
Includes mDNS hostname provisioning. Targets ESP32-S3 hardware.

Arguments:
  port    Serial port to use for upload. Default: /dev/ttyACM0

Examples:
  arduino-code/bin/flash-esp32-s3-ws.sh
  arduino-code/bin/flash-esp32-s3-ws.sh /dev/ttyACM1
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

PORT="${1:-$DEFAULT_PORT}"
ARDUINO_CLI="$(resolve_arduino_cli)"
GIT_HASH="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
if [[ -n "$(git -C "$ROOT_DIR" status --porcelain -- arduino-code 2>/dev/null)" ]]; then
  GIT_HASH="${GIT_HASH}-dirty"
fi
HASH_FLAG="compiler.cpp.extra_flags=-DGIT_COMMIT_HASH=\"${GIT_HASH}\""

printf 'Using arduino-cli: %s\n' "$ARDUINO_CLI"
printf 'Sketch: %s\n' "$SKETCH_PATH"
printf 'Port: %s\n' "$PORT"
printf 'FQBN: %s\n' "$FQBN"
printf 'Git hash: %s\n' "$GIT_HASH"

"$ARDUINO_CLI" compile --fqbn "$FQBN" --build-property "$HASH_FLAG" "$SKETCH_PATH"
"$ARDUINO_CLI" upload -p "$PORT" --fqbn "$FQBN" "$SKETCH_PATH"

printf 'ESP32-S3 WS flash complete.\n'
