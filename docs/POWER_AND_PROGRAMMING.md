# Power, Wiring and Programming the Two Boards

The car has two boards that share one serial link:

| Board | Does | Programs over |
|-------|------|---------------|
| Arduino UNO | Motors, ultrasonic, IR line sensors, IMU, battery reading | USB, on its **only** hardware serial port |
| ESP32 camera board (S3 or WROVER) | Camera, Wi-Fi, web UI, control socket | Its own USB port |

## Power

- The car runs on an **18650 lithium battery pack**, not AA batteries.
- The UNO reports battery voltage to the web UI (`N=25`, `BV` in centivolts), so low packs show up on the dashboard.

## The serial link between the boards

The ESP32 relays every command to the UNO over `Serial2` at 9600 baud. On the UNO side this lands on pins 0 and 1, the same pins its USB chip uses.

| ESP32 board | ESP32 RX | ESP32 TX | Kit |
|-------------|----------|----------|-----|
| ESP32-WROVER | GPIO 33 | GPIO 4 | Older kit, MPU6050 IMU |
| ESP32-S3-WROOM-1 (vendor V1.3) | GPIO 3 | GPIO 40 | Newer kit, QMI8658C IMU |

The firmware picks these pins from `board_profile.h`. See [ESP32-S3 Troubleshooting](ESP32_S3_TROUBLESHOOTING.md) for why the S3 does not use TX=1 and why GPIO 4 conflicts with the WROVER camera.

## Why flashing the UNO fails with the car assembled

The UNO has a single hardware serial port. USB uploads use it, and the ESP32's TX line is wired to the same RX pin. While the ESP32 is powered, it holds that line and fights the USB chip, so the upload fails or times out.

### Flashing the UNO

1. Turn the car battery **off**.
2. Disconnect the ESP32 from the UNO's serial pins.
3. Connect the UNO to USB on its own and run the UNO flash script for the kit (see [Flash Matrix](FLASH_MATRIX.md)).
4. Unplug USB and reconnect the ESP32.

UNO firmware is stable, so this is mostly a once-per-season or new-build step.

### Flashing the ESP32

The ESP32 has its own USB port, so it does not need the UNO disconnected.

1. Turn the car battery **off**.
2. Connect the ESP32's USB port and run the camera flash script for the board.

To confirm on our cars: whether the ESP32 on USB power alone backfeeds or disturbs the UNO, and whether any kit needs the battery on during an ESP32 flash.

## Proposed fix: a switch on the ESP32 TX wire

Unplugging headers is slow and easy to get wrong in a class. A small switch or removable jumper on the ESP32 TX → UNO RX wire would let a student flip it off, flash the UNO, and flip it back. Not yet built or tested.
