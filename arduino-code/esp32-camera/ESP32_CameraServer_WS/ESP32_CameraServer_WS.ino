/*
 * ELEGOO Smart Robot Car V4.0 - ESP32 Camera Web Server (WS / mDNS tier)
 * Tier 3: mDNS hostname provisioning, WebSocket control (in progress)
 * Supports ESP32-WROVER and ESP32-S3 via board_profile.h
 */
#include "CameraWebServer_WS.h"
#include "board_profile.h"
#include <WiFi.h>
#include "esp_camera.h"

// Set by the flash scripts from `git rev-parse --short HEAD` ("-dirty" if
// arduino-code has uncommitted changes). Builds from the Arduino IDE say "unknown".
#ifndef GIT_COMMIT_HASH
#define GIT_COMMIT_HASH "unknown"
#endif

// Global, not in a namespace: app_httpd.cpp and CameraWebServer_WS.cpp read it.
const char *kProjectFirmwareVersion = "smartcar4activities-esp32-ws+" GIT_COMMIT_HASH;

WiFiServer server(100);
CameraWebServer_WS CameraWebServerWS;

bool WA_en = false;

// Forward declarations for functions defined in app_httpd.cpp
bool WsIsClientConnected();
void WsSerialPoll();

// TCP socket state — static so state is preserved across loop() calls
static WiFiClient s_tcp_client;
static String s_tcp_read_buf;
static String s_tcp_send_buf;
static bool s_tcp_frame_started = false;
static uint8_t s_tcp_hb_miss = 0;
static bool s_tcp_hb_pending = false;
static unsigned long s_tcp_hb_time = 0;

bool TcpClientActive()
{
  return s_tcp_client && s_tcp_client.connected();
}

// WiFiClient is not thread-safe and the loop task owns s_tcp_client. The HTTP server
// task (WebSocket handlers) reads only this flag, which the loop task refreshes.
static volatile bool s_tcp_active_flag = false;

bool TcpClientActiveCached()
{
  return s_tcp_active_flag;
}

// Called by WsSerialPoll() for each complete UNO frame.
void TcpSendFrame(const String &frame)
{
  if (TcpClientActive())
  {
    s_tcp_client.print(frame);
    Serial.print(frame);
  }
}

static void SocketServer_TestInner(void)
{
  // A WebSocket DRIVER and a bridge never share the UNO serial link. Whoever got
  // there first keeps the car; watchers (WebSocket clients without the driver slot)
  // do not block the bridge.
  if (WsIsClientConnected())
  {
    if (TcpClientActive())
    {
      s_tcp_client.stop();
      Serial2.print("{\"N\":100}");
      Serial.println("[TCP] Disconnected: WebSocket client took over");
    }
    WiFiClient rejected = server.available();
    if (rejected)
    {
      rejected.stop();
    }
    WA_en = false;
    return;
  }

  if (!TcpClientActive())
  {
    WiFiClient newClient = server.available();
    if (newClient)
    {
      s_tcp_client = newClient;
      s_tcp_read_buf = "";
      s_tcp_send_buf = "";
      s_tcp_frame_started = false;
      s_tcp_hb_miss = 0;
      s_tcp_hb_pending = false;
      s_tcp_hb_time = millis();
      WA_en = true;
      Serial.println("[TCP] Client connected");
    }
    else
    {
      if (WA_en)
      {
        WA_en = false;
        Serial2.print("{\"N\":100}");
      }
      return;
    }
  }

  // Read from TCP → Serial2
  while (s_tcp_client.available())
  {
    char c = s_tcp_client.read();
    Serial.print(c);
    if (!s_tcp_frame_started && c == '{')
    {
      s_tcp_frame_started = true;
    }
    if (s_tcp_frame_started && c != ' ')
    {
      s_tcp_read_buf += c;
    }
    if (s_tcp_frame_started && c == '}')
    {
      s_tcp_frame_started = false;
      if (s_tcp_read_buf.equals("{Heartbeat}"))
      {
        s_tcp_hb_pending = true;
      }
      else
      {
        Serial2.print(s_tcp_read_buf);
      }
      s_tcp_read_buf = "";
    }
  }

  // UNO -> TCP is done by WsSerialPoll(), the only reader of Serial2.

  // Heartbeat every 1 s; disconnect after 3 missed replies
  if (millis() - s_tcp_hb_time > 1000)
  {
    s_tcp_client.print("{Heartbeat}");
    if (s_tcp_hb_pending)
    {
      s_tcp_hb_pending = false;
      s_tcp_hb_miss = 0;
    }
    else
    {
      s_tcp_hb_miss++;
    }
    if (s_tcp_hb_miss > 3)
    {
      Serial.println("[TCP] Heartbeat timeout, disconnecting");
      s_tcp_client.stop();
      Serial2.print("{\"N\":100}");
      s_tcp_hb_miss = 0;
      WA_en = false;
      return;
    }
    s_tcp_hb_time = millis();
  }
}

void SocketServer_Test(void)
{
  SocketServer_TestInner();
  s_tcp_active_flag = TcpClientActive();
}

void setup()
{
  Serial.begin(115200);
  Serial.printf("Firmware version: %s\r\n", kProjectFirmwareVersion);
  Serial.printf("Board profile: %s\r\n", CAR_BOARD_PROFILE_LABEL);
  Serial.printf("Serial2 RX=%d TX=%d\r\n", CAR_UART_RX_PIN, CAR_UART_TX_PIN);
  Serial.printf("STA MAC: %s\r\n", WiFi.macAddress().c_str());
  Serial.printf("AP MAC: %s\r\n", WiFi.softAPmacAddress().c_str());
  Serial2.begin(9600, SERIAL_8N1, CAR_UART_RX_PIN, CAR_UART_TX_PIN);

  if (CameraWebServerWS.HasSavedStationCredentials())
  {
    Serial.println("Saved Wi-Fi found. Send 'r' within 3s to clear and force AP mode...");
    unsigned long deadline = millis() + 3000;
    while (millis() < deadline)
    {
      if (Serial.available() && Serial.read() == 'r')
      {
        CameraWebServerWS.ClearStationCredentials();
        Serial.println("Credentials cleared. Starting in AP mode.");
        break;
      }
    }
  }

  CameraWebServerWS.CameraWebServer_WS_Init();
  server.begin();
}

void loop()
{
  CameraWebServerWS.CameraWebServer_WS_Loop();
  WsSerialPoll();
  SocketServer_Test();
}
