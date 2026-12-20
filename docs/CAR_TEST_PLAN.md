# Car Acceptance Test Plan

Run these checks after provisioning a new car or before a class session.

## Automated checks (run first)

```bash
# Tier 3 WS firmware — by mDNS hostname
arduino-code/bin/verify-car.sh --hostname hiro1

# Tier 2 class firmware or AP fallback — by IP
arduino-code/bin/verify-car.sh --ip 192.168.4.1
```

The script checks:
1. Host reachable (ping)
2. `/wifi/status` returns JSON with correct `car_name`, `saved_hostname`, `sta_connected`
3. Camera HTTP server reachable (port 80)
4. Camera stream reachable (port 81)
5. Car control TCP port 100 open

Exit code is the number of failed tests. Fix any failures before continuing.

---

## Manual checks

### 6. Bridge and UI connect

1. Start the control stack: `cd wifi-control-ui && npm run car`
2. Set in UI:
   - Bridge Host:Port = `localhost:8787`
   - Car Host = `<hostname>.local` or IP
   - Car TCP Port = `100`
3. Click `Connect Bridge + Car`
4. Confirm `Bridge: online` and `Car TCP: online`

### 7. Manual control

1. Select `FPV / Manual`, click `Turn ON Selected`
2. Briefly test joystick or D-pad
3. Confirm car moves and stops cleanly
4. Press `■` (stop) to end

---

## Recovery path checks (new cars or after issues)

### 8. Serial recovery

1. Connect car via USB, open serial monitor at 115200 baud
2. Reset the car
3. Confirm prompt: `Saved Wi-Fi found. Send 'r' within 3s to clear and force AP mode...`
4. Send `r`
5. Confirm: `Credentials cleared. Starting in AP mode.`
6. Confirm car AP `ELEGOO-...` appears

### 9. Fallback AP

1. Take car out of range of the saved Wi-Fi network, or rename/disable the saved network
2. Power on
3. Wait up to 20 seconds
4. Confirm `ELEGOO-...` AP appears and `192.168.4.1` is reachable

### 10. Re-provision

1. Run provisioning script with updated hostname or car name
2. After boot, run `verify-car.sh` again
3. Confirm `/wifi/status` reflects the new values

---

## Drive page (#31, Tier 3 WS firmware only)

The mock (`wifi-control-ui/tools/mock-car.test.mjs`) checks the role rules only. These need a real car.

1. **Page loads.** `http://<car>/` shows the driving page with the car name and firmware version. `http://<car>/camera` shows the stock camera page. Do this in AP mode (`192.168.4.1`) and on the LAN.
2. **`/ws` exists.** Serial log has no `[HTTP] Failed to register` line. (Before the `max_uri_handlers` fix, `/ws` was the registration that failed.)
3. **Drive.** Joystick and D-pad move the car in the right directions. Releasing, switching tabs, locking the phone and closing the page each stop it.
4. **Keepalive failsafe.** While driving, turn Wi-Fi off on the phone. The car stops within about 1 s (serial: `Driver keepalive lost`).
5. **Roles.** A second phone opens the page: it shows "Watching", cannot drive, sees distance and battery, and gets a still image. When the driver leaves, the watcher gets "Take control" and can drive.
6. **Bridge first-come-first-served.** With a bridge connected, a phone can only watch. With a phone driving, the bridge is refused. Dashboard Direct mode shows "watching only" when it is not the driver.
7. **Camera.** The driver's stream plays while the car drives, with no visible lag in driving.
8. **Socket and AP limits.** Join phones one at a time until something fails: note how many watchers work, whether driving stays responsive, and whether a new phone can still load the page when the table is full. The car's own AP allows about 4 stations.
9. **Back button.** Tap "Camera settings", press Back: the page reconnects.
10. **Phones.** Repeat 1 to 5 on iOS Safari and Android Chrome. Touch joystick, no page scroll or zoom while driving.
11. **Both kits.** S3/QMI8658C and WROVER/MPU6050.

---

## Hardware variant notes

| Check | ESP32-S3 | ESP32-WROVER |
|-------|----------|--------------|
| Serial port | `/dev/ttyACM0` | `/dev/ttyUSB0` |
| Provision script | `provision-car-s3.sh` | `provision-car-wrover.sh` |
| Flash script | `flash-esp32-s3-ws.sh` | `flash-esp32-wrover-ws.sh` |
| Ping port default | AP: `192.168.4.1` / LAN: hostname | same |

Both variants run the same firmware and pass the same tests.
