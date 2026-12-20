# Pre-Session Setup

The night-before and day-of checklist for getting a fleet of cars ready for a class. It points to the detailed docs rather than repeating them.

Goal: every car in the room runs the same known build, and you can tell which build it is.

## The night before

### 1. Pick one build and write it down

```bash
git checkout main
git pull
git rev-parse --short HEAD
```

Flash every car from this one checkout. Don't flash some cars from another laptop or an older copy: that is how mismatched cars happened at the March session.

Write the short hash on your session notes.

### 2. Sort the cars by kit

Each kit needs its own UNO sketch and ESP32 script. See [Flash Matrix](FLASH_MATRIX.md).

| Kit | ESP32 board | UNO IMU |
|-----|-------------|---------|
| Older | ESP32-WROVER | MPU6050 |
| Newer | ESP32-S3-WROOM-1 | QMI8658C |

### 3. Flash the UNO (only when it needs it)

UNO firmware is stable, so most cars can skip this. When a car does need it, flash the UNO **by itself**:

1. Battery **off**.
2. Disconnect the ESP32 from the UNO serial pins.
3. Plug in the UNO's USB and run the kit's script:
   - older kit: `arduino-code/bin/flash-uno-imu.sh`
   - newer kit: `arduino-code/bin/flash-uno-qmi-imu.sh`
4. Unplug USB and reconnect the ESP32.

Why: see [Power, Wiring and Programming](POWER_AND_PROGRAMMING.md).

### 4. Flash the ESP32 camera board

Battery off, USB into the ESP32. For class, use the Tier 2 firmware:

```bash
arduino-code/bin/flash-esp32-s3.sh       # newer kit
arduino-code/bin/flash-esp32-wrover.sh   # older kit
```

For Tier 3 cars with a hostname, use `provision-car-s3.sh` or `provision-car-wrover.sh` instead (see [Quickstart](QUICKSTART.md), step 0a).

Not built yet: over-the-air updates from the web UI (#15). For now every ESP32 flash is over USB.

### 5. Check the version

Open a serial monitor at 115200 and reset the car. The boot log prints:

```
Firmware version: smartcar4activities-esp32+<hash>
```

The hash must match the one you wrote down. `-dirty` means the checkout had uncommitted changes; `unknown` means the build didn't come from the flash scripts. Reflash either way.

This needs the commit-hash change (#28). Before it is merged, every build reports `2026-03-22`, so you can't tell builds apart. Not built yet: showing the version on the car's web page and the dashboard (#20).

### 6. Sticker the car

Put a sticker on each car with:

- car name or number
- kit (S3 or WROVER)
- firmware hash
- IP address or hostname, once it is on the session network

### 7. Verify on the network

Power the car from its battery, connect it to the session network, then run:

```bash
arduino-code/bin/verify-car.sh --ip <car-ip>
arduino-code/bin/verify-car.sh --hostname <hostname>   # Tier 3 only
```

It checks ping, `/wifi/status`, the camera page, the stream and control port 100. The exit code is the number of failures. Then drive the car by hand once, following [Car Test Plan](CAR_TEST_PLAN.md).

### 8. Charge the packs

Charge every 18650 pack. Low packs show up as battery voltage in the web UI.

## On the day

1. Set up the router first. Use 2.4 GHz on a fixed channel, not auto: auto channel selection picked DFS channels that Linux laptops could not see.
2. Start the control stack on the instructor laptop:

   ```bash
   cd wifi-control-ui
   npm install
   npm run car
   ```

3. Power on cars a few at a time and check each one shows up.
4. In the UI, use `localhost:8787` as the bridge only when the browser is on the same laptop. From another laptop or a phone, use the instructor laptop's LAN IP and port 8787.

Not built yet: the fleet dashboard (#17) and cars registering themselves (#18). For now, find cars from the stickers, the router's client list or the serial log.

## When something goes wrong

| Problem | Try |
|---------|-----|
| Car not on the network | It may have fallen back to its own AP. Join `ELEGOO-...` and use `192.168.4.1`. |
| Car stuck trying an old network | USB serial at 115200, reset, press `r` within 3 seconds to clear Wi-Fi and force AP mode. |
| Camera works but car won't move | Check the ESP32 ↔ UNO serial wires, and that the UNO sketch matches the kit. |
| Controls and telemetry fail from a second device | The bridge is set to `localhost`. Use the instructor laptop's LAN IP. |
| Car behaves differently from last night | Check the boot log hash against your notes and reflash from the same checkout. |
| UNO upload fails | Battery off, ESP32 disconnected, try again. |
| `Car TCP` drops | Restart the bridge and reconnect. |

More detail: [ESP32-S3 Troubleshooting](ESP32_S3_TROUBLESHOOTING.md).
