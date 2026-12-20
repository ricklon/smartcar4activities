#include "esp_http_server.h"
#include "esp_timer.h"
#include "esp_camera.h"
#include "img_converters.h"
#include "CameraWebServer_WS.h"
#include "camera_index.h"
#include "drive_page.h"
#include <unistd.h>
#include "Arduino.h"
#include <ctype.h>

// Forward declarations — defined in ESP32_CameraServer_WS.ino
extern const char *kProjectFirmwareVersion;
extern bool TcpClientActiveCached(); // flag kept by the loop task; never touch the WiFiClient from here
extern void TcpSendFrame(const String &frame);

#define PART_BOUNDARY "123456789000000000000987654321"
static const char *_STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char *_STREAM_BOUNDARY = "\r\n";
static const char *_STREAM_PART = "Len: %u\r\n";
static const char *_STREAM_BOUNDARY_test = "\r\n--" PART_BOUNDARY "\r\n";
static const char *_STREAM_PART_test = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

httpd_handle_t stream_httpd = NULL;
httpd_handle_t camera_httpd = NULL;

static int from_hex(char c)
{
  if (c >= '0' && c <= '9')
  {
    return c - '0';
  }
  c = tolower(c);
  if (c >= 'a' && c <= 'f')
  {
    return 10 + (c - 'a');
  }
  return -1;
}

static String url_decode(const String &input)
{
  String decoded;
  decoded.reserve(input.length());
  for (size_t i = 0; i < input.length(); ++i)
  {
    char c = input.charAt(i);
    if (c == '+')
    {
      decoded += ' ';
    }
    else if (c == '%' && i + 2 < input.length())
    {
      int hi = from_hex(input.charAt(i + 1));
      int lo = from_hex(input.charAt(i + 2));
      if (hi >= 0 && lo >= 0)
      {
        decoded += char((hi << 4) | lo);
        i += 2;
      }
      else
      {
        decoded += c;
      }
    }
    else
    {
      decoded += c;
    }
  }
  return decoded;
}

static String form_value(const String &body, const String &key)
{
  String prefix = key + "=";
  int start = body.indexOf(prefix);
  if (start < 0)
  {
    return "";
  }
  start += prefix.length();
  int end = body.indexOf('&', start);
  if (end < 0)
  {
    end = body.length();
  }
  return url_decode(body.substring(start, end));
}

static esp_err_t wifi_page_handler(httpd_req_t *req)
{
  String saved_hostname = CameraWebServerWS.GetSavedStationHostname();
  String mdns_name = CameraWebServerWS.GetMdnsName();
  String car_name = CameraWebServerWS.GetCarName();
  String html;
  html.reserve(2900);
  html += "<!doctype html><html><head><meta charset='utf-8'><title>Wi-Fi Setup</title>";
  html += "<meta name='viewport' content='width=device-width, initial-scale=1'>";
  html += "<style>body{font-family:sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;}form{display:grid;gap:.75rem;margin:1rem 0;}input{padding:.65rem;font-size:1rem;}button{padding:.7rem 1rem;font-size:1rem;}code{background:#eee;padding:.1rem .3rem;} .card{border:1px solid #ddd;border-radius:10px;padding:1rem;margin:1rem 0;}</style></head><body>";
  html += "<h1>ESP32 Wi-Fi Setup</h1>";
  html += "<div class='card'><p><strong>Firmware Version:</strong> <code>" + String(kProjectFirmwareVersion) + "</code></p>";
  html += "<p><strong>Car Name:</strong> " + (car_name.length() ? car_name : String("(not set)")) + "</p>";
  html += "<p><strong>Mode:</strong> " + CameraWebServerWS.GetModeLabel() + "</p>";
  html += "<p><strong>AP SSID:</strong> " + CameraWebServerWS.GetActiveAccessPointSSID() + "</p>";
  html += "<p><strong>AP IP:</strong> " + CameraWebServerWS.GetAccessPointIP() + "</p>";
  html += "<p><strong>Saved STA SSID:</strong> " + CameraWebServerWS.GetSavedStationSSID() + "</p>";
  html += "<p><strong>Saved Hostname:</strong> " + (saved_hostname.length() ? saved_hostname : String("(none)")) + "</p>";
  html += "<p><strong>mDNS Name:</strong> " + (mdns_name.length() ? mdns_name : String("(not configured)")) + "</p>";
  html += "<p><strong>STA Connected:</strong> " + String(CameraWebServerWS.IsStationConnected() ? "yes" : "no") + "</p>";
  html += "<p><strong>STA IP:</strong> " + CameraWebServerWS.GetStationIP() + "</p></div>";
  html += "<div class='card'><h2>Join Local Wi-Fi</h2><form method='POST' action='/wifi/config'>";
  html += "<input name='ssid' placeholder='Wi-Fi SSID' maxlength='32' required>";
  html += "<input name='password' placeholder='Wi-Fi Password' maxlength='63' type='password'>";
  html += "<input name='hostname' placeholder='Optional hostname, e.g. hiro1' maxlength='63' pattern='[a-z0-9-]+' value='" + saved_hostname + "'>";
  html += "<input name='dashboard_url' placeholder='Fleet dashboard URL, e.g. http://192.168.1.10:8788' maxlength='120' value='" + CameraWebServerWS.GetDashboardUrl() + "'>";
  html += "<button type='submit'>Save And Reboot</button></form>";
  html += "<p>This stores credentials in NVS, reboots, tries STA first, and falls back to AP if join fails.</p>";
  html += "<p>Hostnames are optional and should be unique within your classroom, for example <code>hiro1</code>.</p></div>";
  html += "<div class='card'><h2>Forget Saved Wi-Fi</h2><form method='POST' action='/wifi/forget'>";
  html += "<button type='submit'>Forget And Reboot To AP</button></form></div>";
  html += "<p>JSON status is available at <code>/wifi/status</code>.</p></body></html>";

  httpd_resp_set_type(req, "text/html");
  return httpd_resp_send(req, html.c_str(), html.length());
}

static esp_err_t wifi_status_handler(httpd_req_t *req)
{
  String json = "{";
  json += "\"firmware_version\":\"" + String(kProjectFirmwareVersion) + "\",";
  json += "\"mode\":\"" + CameraWebServerWS.GetModeLabel() + "\",";
  json += "\"ap_ssid\":\"" + CameraWebServerWS.GetActiveAccessPointSSID() + "\",";
  json += "\"ap_ip\":\"" + CameraWebServerWS.GetAccessPointIP() + "\",";
  json += "\"saved_sta_ssid\":\"" + CameraWebServerWS.GetSavedStationSSID() + "\",";
  json += "\"saved_hostname\":\"" + CameraWebServerWS.GetSavedStationHostname() + "\",";
  json += "\"car_name\":\"" + CameraWebServerWS.GetCarName() + "\",";
  json += "\"sta_connected\":";
  json += CameraWebServerWS.IsStationConnected() ? "true" : "false";
  json += ",\"sta_ip\":\"" + CameraWebServerWS.GetStationIP() + "\",";
  json += "\"mdns_name\":\"" + CameraWebServerWS.GetMdnsName() + "\"}";

  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  return httpd_resp_send(req, json.c_str(), json.length());
}

static esp_err_t wifi_config_handler(httpd_req_t *req)
{
  int total = req->content_len;
  if (total <= 0 || total > 512)
  {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "invalid request body");
    return ESP_FAIL;
  }

  char body[513];
  int received = httpd_req_recv(req, body, total);
  if (received <= 0)
  {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "failed to read request body");
    return ESP_FAIL;
  }
  body[received] = '\0';

  String form = String(body);
  String station_ssid = form_value(form, "ssid");
  String station_password = form_value(form, "password");
  String station_hostname = form_value(form, "hostname");
  String dashboard_url = form_value(form, "dashboard_url");

  if (station_ssid.length() == 0)
  {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "ssid is required");
    return ESP_FAIL;
  }

  if (station_hostname.endsWith(".local"))
  {
    station_hostname.remove(station_hostname.length() - 6);
  }

  if (station_hostname.length() > 0 && !CameraWebServerWS.IsValidHostnameLabel(station_hostname))
  {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "hostname must use lowercase letters, numbers, and hyphens only");
    return ESP_FAIL;
  }

  dashboard_url.trim();
  if (dashboard_url.length() > 0)
  {
    bool has_scheme = dashboard_url.startsWith("http://") || dashboard_url.startsWith("https://");
    bool has_bad_char = dashboard_url.indexOf('"') >= 0 || dashboard_url.indexOf('\'') >= 0 ||
                        dashboard_url.indexOf('<') >= 0 || dashboard_url.indexOf('>') >= 0 ||
                        dashboard_url.indexOf(' ') >= 0;
    if (!has_scheme || has_bad_char)
    {
      httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "dashboard_url must start with http:// and contain no spaces or quotes");
      return ESP_FAIL;
    }
  }

  if (!CameraWebServerWS.SaveStationCredentials(station_ssid, station_password, station_hostname))
  {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "failed to save credentials");
    return ESP_FAIL;
  }

  // An empty value clears the saved dashboard.
  if (!CameraWebServerWS.SaveDashboardUrl(dashboard_url))
  {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "failed to save dashboard url");
    return ESP_FAIL;
  }

  String html;
  html += "<!doctype html><html><body><h1>Wi-Fi Saved</h1>";
  html += "<p>Saved SSID <strong>" + station_ssid + "</strong>.</p>";
  if (dashboard_url.length() > 0)
  {
    html += "<p>Will register with dashboard <strong>" + dashboard_url + "</strong>.</p>";
  }
  if (station_hostname.length() > 0)
  {
    html += "<p>Saved hostname <strong>" + station_hostname + ".local</strong>.</p>";
  }
  html += "<p>Rebooting now. After reboot, the device will try your local network first and fall back to its own AP if it cannot connect.</p>";
  html += "</body></html>";
  httpd_resp_set_type(req, "text/html");
  httpd_resp_send(req, html.c_str(), html.length());
  delay(500);
  ESP.restart();
  return ESP_OK;
}

static esp_err_t wifi_forget_handler(httpd_req_t *req)
{
  CameraWebServerWS.ClearStationCredentials();
  String html = "<!doctype html><html><body><h1>Wi-Fi Cleared</h1><p>Saved local network credentials were removed. Rebooting to AP mode.</p></body></html>";
  httpd_resp_set_type(req, "text/html");
  httpd_resp_send(req, html.c_str(), html.length());
  delay(500);
  ESP.restart();
  return ESP_OK;
}

static size_t jpg_encode_stream(void *arg, size_t index, const void *data, size_t len)
{
  httpd_req_t *req = (httpd_req_t *)arg;
  if (!index)
  {
  }
  if (httpd_resp_send_chunk(req, (const char *)data, len) != ESP_OK)
  {
    return 0;
  }
  return len;
}

static esp_err_t capture_handler(httpd_req_t *req)
{
  camera_fb_t *fb = NULL;
  esp_err_t res = ESP_OK;
  int64_t fr_start = esp_timer_get_time();

  fb = esp_camera_fb_get();
  if (!fb)
  {
    Serial.println("Camera capture failed");
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }

  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Connection", "close"); // watchers poll this; do not pin a socket each
  httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

  size_t fb_len = 0;
  if (fb->format == PIXFORMAT_JPEG)
  {
    fb_len = fb->len;
    res = httpd_resp_send(req, (const char *)fb->buf, fb->len);
  }
  else
  {
    struct jpg_chunking_t {
      httpd_req_t *req;
      size_t len;
    } jchunk = {req, 0};
    res = frame2jpg_cb(fb, 80, jpg_encode_stream, &jchunk) ? ESP_OK : ESP_FAIL;
    httpd_resp_send_chunk(req, NULL, 0);
    fb_len = jchunk.len;
  }
  esp_camera_fb_return(fb);
  int64_t fr_end = esp_timer_get_time();
  Serial.printf("JPG: %uB %ums\n", (uint32_t)(fb_len), (uint32_t)((fr_end - fr_start) / 1000));
  return res;
}

static esp_err_t stream_handler(httpd_req_t *req)
{
  camera_fb_t *fb = NULL;
  esp_err_t res = ESP_OK;
  size_t _jpg_buf_len = 0;
  uint8_t *_jpg_buf = NULL;
  char *part_buf[64];
  int64_t fr_start = 0;

  static int64_t last_frame = 0;
  if (!last_frame)
  {
    last_frame = esp_timer_get_time();
  }

  res = httpd_resp_set_type(req, _STREAM_CONTENT_TYPE);
  if (res != ESP_OK)
  {
    return res;
  }

  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  
  while (true)
  {
    fb = esp_camera_fb_get();
    if (!fb)
    {
      Serial.println("Camera capture failed");
      res = ESP_FAIL;
    }
    else
    {
      fr_start = esp_timer_get_time();
      if (fb->format != PIXFORMAT_JPEG)
      {
        bool jpeg_converted = frame2jpg(fb, 80, &_jpg_buf, &_jpg_buf_len);
        esp_camera_fb_return(fb);
        fb = NULL;
        if (!jpeg_converted)
        {
          Serial.println("JPEG compression failed");
          res = ESP_FAIL;
        }
      }
      else
      {
        _jpg_buf_len = fb->len;
        _jpg_buf = fb->buf;
      }
    }
    
    if (res == ESP_OK)
    {
      size_t hlen = snprintf((char *)part_buf, 64, _STREAM_PART_test, _jpg_buf_len);
      res = httpd_resp_send_chunk(req, (const char *)part_buf, hlen);
    }
    if (res == ESP_OK)
    {
      res = httpd_resp_send_chunk(req, (const char *)_jpg_buf, _jpg_buf_len);
    }
    if (res == ESP_OK)
    {
      res = httpd_resp_send_chunk(req, _STREAM_BOUNDARY_test, strlen(_STREAM_BOUNDARY_test));
    }

    if (fb)
    {
      esp_camera_fb_return(fb);
      fb = NULL;
      _jpg_buf = NULL;
    }
    else if (_jpg_buf)
    {
      free(_jpg_buf);
      _jpg_buf = NULL;
    }
    if (res != ESP_OK)
    {
      break;
    }
  }
  last_frame = 0;
  return res;
}

static esp_err_t cmd_handler(httpd_req_t *req)
{
  char *buf;
  size_t buf_len;
  char variable[32] = {0};
  char value[32] = {0};

  buf_len = httpd_req_get_url_query_len(req) + 1;
  if (buf_len > 1)
  {
    buf = (char *)malloc(buf_len);
    if (!buf)
    {
      httpd_resp_send_500(req);
      return ESP_FAIL;
    }
    if (httpd_req_get_url_query_str(req, buf, buf_len) == ESP_OK)
    {
      if (httpd_query_key_value(buf, "var", variable, sizeof(variable)) == ESP_OK &&
          httpd_query_key_value(buf, "val", value, sizeof(value)) == ESP_OK)
      {
      }
      else
      {
        free(buf);
        httpd_resp_send_404(req);
        return ESP_FAIL;
      }
    }
    else
    {
      free(buf);
      httpd_resp_send_404(req);
      return ESP_FAIL;
    }
    free(buf);
  }
  else
  {
    httpd_resp_send_404(req);
    return ESP_FAIL;
  }

  int val = atoi(value);
  Serial.println(val);
  Serial.println(variable);
  sensor_t *s = esp_camera_sensor_get();
  int res = 0;

  if (!strcmp(variable, "framesize"))
  {
    if (s->pixformat == PIXFORMAT_JPEG)
      res = s->set_framesize(s, (framesize_t)val);
  }
  else if (!strcmp(variable, "quality"))
    res = s->set_quality(s, val);
  else if (!strcmp(variable, "contrast"))
    res = s->set_contrast(s, val);
  else if (!strcmp(variable, "brightness"))
    res = s->set_brightness(s, val);
  else if (!strcmp(variable, "saturation"))
    res = s->set_saturation(s, val);
  else if (!strcmp(variable, "gainceiling"))
    res = s->set_gainceiling(s, (gainceiling_t)val);
  else if (!strcmp(variable, "colorbar"))
    res = s->set_colorbar(s, val);
  else if (!strcmp(variable, "awb"))
    res = s->set_whitebal(s, val);
  else if (!strcmp(variable, "agc"))
    res = s->set_gain_ctrl(s, val);
  else if (!strcmp(variable, "aec"))
    res = s->set_exposure_ctrl(s, val);
  else if (!strcmp(variable, "hmirror"))
    res = s->set_hmirror(s, val);
  else if (!strcmp(variable, "vflip"))
    res = s->set_vflip(s, val);
  else if (!strcmp(variable, "awb_gain"))
    res = s->set_awb_gain(s, val);
  else if (!strcmp(variable, "agc_gain"))
    res = s->set_agc_gain(s, val);
  else if (!strcmp(variable, "aec_value"))
    res = s->set_aec_value(s, val);
  else if (!strcmp(variable, "aec2"))
    res = s->set_aec2(s, val);
  else if (!strcmp(variable, "dcw"))
    res = s->set_dcw(s, val);
  else if (!strcmp(variable, "bpc"))
    res = s->set_bpc(s, val);
  else if (!strcmp(variable, "wpc"))
    res = s->set_wpc(s, val);
  else if (!strcmp(variable, "raw_gma"))
    res = s->set_raw_gma(s, val);
  else if (!strcmp(variable, "lenc"))
    res = s->set_lenc(s, val);
  else if (!strcmp(variable, "special_effect"))
    res = s->set_special_effect(s, val);
  else if (!strcmp(variable, "wb_mode"))
    res = s->set_wb_mode(s, val);
  else if (!strcmp(variable, "ae_level"))
    res = s->set_ae_level(s, val);
  else
  {
    res = -1;
  }

  if (res)
  {
    return httpd_resp_send_500(req);
  }

  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  return httpd_resp_send(req, NULL, 0);
}

static esp_err_t status_handler(httpd_req_t *req)
{
  static char json_response[1024];

  sensor_t *s = esp_camera_sensor_get();
  char *p = json_response;
  *p++ = '{';

  p += sprintf(p, "\"framesize\":%u,", s->status.framesize);
  p += sprintf(p, "\"quality\":%u,", s->status.quality);
  p += sprintf(p, "\"brightness\":%d,", s->status.brightness);
  p += sprintf(p, "\"contrast\":%d,", s->status.contrast);
  p += sprintf(p, "\"saturation\":%d,", s->status.saturation);
  p += sprintf(p, "\"sharpness\":%d,", s->status.sharpness);
  p += sprintf(p, "\"special_effect\":%u,", s->status.special_effect);
  p += sprintf(p, "\"wb_mode\":%u,", s->status.wb_mode);
  p += sprintf(p, "\"awb\":%u,", s->status.awb);
  p += sprintf(p, "\"awb_gain\":%u,", s->status.awb_gain);
  p += sprintf(p, "\"aec\":%u,", s->status.aec);
  p += sprintf(p, "\"aec2\":%u,", s->status.aec2);
  p += sprintf(p, "\"ae_level\":%d,", s->status.ae_level);
  p += sprintf(p, "\"aec_value\":%u,", s->status.aec_value);
  p += sprintf(p, "\"agc\":%u,", s->status.agc);
  p += sprintf(p, "\"agc_gain\":%u,", s->status.agc_gain);
  p += sprintf(p, "\"gainceiling\":%u,", s->status.gainceiling);
  p += sprintf(p, "\"bpc\":%u,", s->status.bpc);
  p += sprintf(p, "\"wpc\":%u,", s->status.wpc);
  p += sprintf(p, "\"raw_gma\":%u,", s->status.raw_gma);
  p += sprintf(p, "\"lenc\":%u,", s->status.lenc);
  p += sprintf(p, "\"vflip\":%u,", s->status.vflip);
  p += sprintf(p, "\"hmirror\":%u,", s->status.hmirror);
  p += sprintf(p, "\"dcw\":%u,", s->status.dcw);
  p += sprintf(p, "\"colorbar\":%u", s->status.colorbar);
  *p++ = '}';
  *p++ = 0;
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  return httpd_resp_send(req, json_response, strlen(json_response));
}

static esp_err_t index_handler(httpd_req_t *req)
{
  httpd_resp_set_type(req, "text/html");
  httpd_resp_set_hdr(req, "Content-Encoding", "gzip");
  sensor_t *s = esp_camera_sensor_get();
  if (s->id.PID == OV3660_PID)
  {
    return httpd_resp_send(req, (const char *)index_ov3660_html_gz, index_ov3660_html_gz_len);
  }
  return httpd_resp_send(req, (const char *)index_ov2640_html_gz, index_ov2640_html_gz_len);
}

// ---------------------------------------------------------------------------
// Drive page — served at "/" (the stock camera settings page moved to "/camera")
// ---------------------------------------------------------------------------

static esp_err_t drive_page_handler(httpd_req_t *req)
{
  httpd_resp_set_type(req, "text/html");
  httpd_resp_set_hdr(req, "Cache-Control", "no-cache");
  httpd_resp_set_hdr(req, "Connection", "close"); // the 7-socket budget is shared with WebSocket clients
  return httpd_resp_send(req, kDrivePageHtml, HTTPD_RESP_USE_STRLEN);
}

// ---------------------------------------------------------------------------
// WebSocket endpoint — /ws
//
// Many clients may connect; exactly one is the DRIVER and the rest are WATCHERS.
//   * The first client becomes the driver, unless a bridge (TCP port 100) client
//     already is. Watchers never take the car away from a driver.
//   * Only the driver's frames reach the UNO. Everything the UNO says goes to
//     every client (and to the bridge), so watchers see the sensor readings.
//   * Frames that start with '@' are for the car, not the UNO:
//       @ka       driver keepalive (arms the stop-on-silence watchdog)
//       @claim    a watcher takes the driver slot if it is free
//       @release  the driver gives the slot up
//     The car sends "@state {json}" to each client when roles change.
// ---------------------------------------------------------------------------

static const int kWsMaxClients = 6;
static const unsigned long kWsKeepaliveTimeoutMs = 1000;
static const unsigned long kWsPongTimeoutMs = 4000;

struct WsClient
{
  int fd;
  unsigned long last_pong;
};

static WsClient ws_clients[kWsMaxClients];
static int ws_driver_fd = -1;
static unsigned long ws_driver_last_frame_ms = 0;
static bool ws_driver_keepalive = false; // armed by the first @ka from this driver
static bool ws_driver_moving = false;    // last command to the UNO was a drive (N=3)
static volatile bool ws_state_dirty = false;
static unsigned long ws_last_ping_ms = 0;
static SemaphoreHandle_t ws_mutex = NULL;

struct WsLock
{
  WsLock() { xSemaphoreTake(ws_mutex, portMAX_DELAY); }
  ~WsLock() { xSemaphoreGive(ws_mutex); }
};

static void uno_stop(void)
{
  Serial2.print("{\"N\":100}");
}

// True when a WebSocket client currently holds the driver slot (the bridge yields to it).
bool WsIsClientConnected()
{
  return ws_driver_fd >= 0;
}

static int ws_find_locked(int fd)
{
  for (int i = 0; i < kWsMaxClients; i++)
  {
    if (ws_clients[i].fd == fd)
    {
      return i;
    }
  }
  return -1;
}

static void ws_become_driver_locked(int fd)
{
  ws_driver_fd = fd;
  ws_driver_last_frame_ms = millis();
  ws_driver_keepalive = false;
  ws_driver_moving = false;
  ws_state_dirty = true;
}

static bool ws_add_client(int fd)
{
  WsLock lock;
  if (ws_find_locked(fd) < 0)
  {
    int slot = ws_find_locked(-1);
    if (slot < 0)
    {
      return false;
    }
    ws_clients[slot].fd = fd;
    ws_clients[slot].last_pong = millis();
  }
  // First come, first served: a bridge that is already driving keeps the car.
  if (ws_driver_fd < 0 && !TcpClientActiveCached())
  {
    ws_become_driver_locked(fd);
  }
  ws_state_dirty = true;
  return true;
}

static void ws_remove_client(int fd)
{
  bool was_driver = false;
  {
    WsLock lock;
    int i = ws_find_locked(fd);
    if (i >= 0)
    {
      ws_clients[i].fd = -1;
      ws_state_dirty = true;
    }
    if (fd == ws_driver_fd)
    {
      ws_driver_fd = -1;
      ws_driver_keepalive = false;
      ws_driver_moving = false;
      was_driver = true;
    }
  }
  if (was_driver)
  {
    uno_stop();
    Serial.printf("[WS] Driver fd=%d gone, car stopped\n", fd);
  }
}

// httpd calls this for every socket it closes (the default would just close it).
static void ws_close_fn(httpd_handle_t hd, int sockfd)
{
  ws_remove_client(sockfd);
  close(sockfd);
}

// Forget a client and have httpd close its socket (used by the main loop when a
// client stops answering or a send fails).
static void ws_drop(int fd)
{
  ws_remove_client(fd);
  httpd_sess_trigger_close(camera_httpd, fd);
}

static esp_err_t ws_send_text(int fd, const char *data, size_t len)
{
  httpd_ws_frame_t pkt;
  memset(&pkt, 0, sizeof(pkt));
  pkt.type = HTTPD_WS_TYPE_TEXT;
  pkt.payload = (uint8_t *)data;
  pkt.len = len;
  return httpd_ws_send_frame_async(camera_httpd, fd, &pkt);
}

static String json_escape(const String &in)
{
  String out;
  for (size_t i = 0; i < in.length(); i++)
  {
    char c = in[i];
    if (c == '"' || c == '\\')
    {
      out += '\\';
      out += c;
    }
    else if ((uint8_t)c >= 0x20)
    {
      out += c;
    }
  }
  return out;
}

static const char *ws_driver_kind_locked()
{
  if (ws_driver_fd >= 0)
  {
    return "ws";
  }
  return TcpClientActiveCached() ? "bridge" : "none";
}

static void ws_handle_at_command(int fd, const String &msg)
{
  WsLock lock;
  if (msg == "@ka")
  {
    if (fd == ws_driver_fd)
    {
      ws_driver_keepalive = true;
      ws_driver_last_frame_ms = millis();
    }
  }
  else if (msg == "@claim")
  {
    if (ws_driver_fd < 0 && !TcpClientActiveCached() && ws_find_locked(fd) >= 0)
    {
      ws_become_driver_locked(fd);
      Serial.printf("[WS] fd=%d took the driver slot\n", fd);
    }
  }
  else if (msg == "@release")
  {
    if (fd == ws_driver_fd)
    {
      ws_driver_fd = -1;
      ws_driver_keepalive = false;
      ws_driver_moving = false;
      ws_state_dirty = true;
      uno_stop();
    }
  }
}

static esp_err_t ws_handler(httpd_req_t *req)
{
  int fd = httpd_req_to_sockfd(req);

  if (req->method == HTTP_GET)
  {
    // WebSocket handshake
    if (!ws_add_client(fd))
    {
      Serial.printf("[WS] Too many clients, refusing fd=%d\n", fd);
      return ESP_FAIL;
    }
    Serial.printf("[WS] Client connected fd=%d\n", fd);
    return ESP_OK;
  }

  httpd_ws_frame_t ws_pkt;
  memset(&ws_pkt, 0, sizeof(httpd_ws_frame_t));

  // Two-step receive: first with len=0 to learn the frame length
  esp_err_t ret = httpd_ws_recv_frame(req, &ws_pkt, 0);
  if (ret != ESP_OK)
  {
    return ret;
  }

  uint8_t *buf = NULL;
  if (ws_pkt.len > 0)
  {
    if (ws_pkt.len > 512)
    {
      return ESP_ERR_INVALID_SIZE;
    }
    buf = (uint8_t *)calloc(1, ws_pkt.len + 1);
    if (!buf)
    {
      return ESP_ERR_NO_MEM;
    }
    ws_pkt.payload = buf;
    ret = httpd_ws_recv_frame(req, &ws_pkt, ws_pkt.len);
    if (ret != ESP_OK)
    {
      free(buf);
      return ret;
    }
  }

  if (ws_pkt.type == HTTPD_WS_TYPE_TEXT)
  {
    String msg = String((char *)ws_pkt.payload, ws_pkt.len);
    if (msg.startsWith("@"))
    {
      ws_handle_at_command(fd, msg);
    }
    else
    {
      bool is_driver;
      {
        WsLock lock;
        is_driver = (fd == ws_driver_fd);
        if (is_driver)
        {
          ws_driver_last_frame_ms = millis();
          if (msg.indexOf("\"N\":3,") >= 0)
          {
            ws_driver_moving = true;
          }
          else if (msg.indexOf("\"N\":100") >= 0 || msg.indexOf("\"N\":110") >= 0 || msg.indexOf("\"N\":101") >= 0)
          {
            ws_driver_moving = false;
          }
        }
      }
      if (is_driver)
      {
        Serial2.print(msg);
        Serial.printf("[WS] -> UNO: %s\n", msg.c_str());
      }
      // A watcher's commands are dropped on purpose.
    }
  }
  else if (ws_pkt.type == HTTPD_WS_TYPE_PONG)
  {
    WsLock lock;
    int i = ws_find_locked(fd);
    if (i >= 0)
    {
      ws_clients[i].last_pong = millis();
    }
  }
  else if (ws_pkt.type == HTTPD_WS_TYPE_CLOSE)
  {
    ws_remove_client(fd);
    Serial.printf("[WS] Client fd=%d closed connection\n", fd);
  }

  if (buf)
  {
    free(buf);
  }
  return ESP_OK;
}

// Copy the current client fds out of the table so frames can be sent without holding the lock.
static int ws_snapshot(int *fds)
{
  WsLock lock;
  int n = 0;
  for (int i = 0; i < kWsMaxClients; i++)
  {
    if (ws_clients[i].fd >= 0)
    {
      fds[n++] = ws_clients[i].fd;
    }
  }
  return n;
}

static void ws_broadcast_state(void)
{
  int fds[kWsMaxClients];
  int n = ws_snapshot(fds);
  int driver_fd;
  const char *kind;
  {
    WsLock lock;
    driver_fd = ws_driver_fd;
    kind = ws_driver_kind_locked();
  }
  int watchers = 0;
  for (int i = 0; i < n; i++)
  {
    if (fds[i] != driver_fd)
    {
      watchers++;
    }
  }
  String name = json_escape(CameraWebServerWS.GetCarName());
  String fw = json_escape(String(kProjectFirmwareVersion));
  for (int i = 0; i < n; i++)
  {
    String msg = "@state {\"you\":\"";
    msg += (fds[i] == driver_fd) ? "driver" : "watcher";
    msg += "\",\"driver\":\"";
    msg += kind;
    msg += "\",\"watchers\":" + String(watchers);
    msg += ",\"name\":\"" + name + "\",\"fw\":\"" + fw + "\"}";
    if (ws_send_text(fds[i], msg.c_str(), msg.length()) != ESP_OK)
    {
      ws_drop(fds[i]);
    }
  }
}

// Called from the main loop. The only reader of Serial2.
void WsSerialPoll(void)
{
  if (camera_httpd == NULL || ws_mutex == NULL)
  {
    return;
  }

  // 1. Everything the UNO says goes to the bridge and to every WebSocket client.
  static String send_buf;
  while (Serial2.available())
  {
    char c = Serial2.read();
    send_buf += c;
    if (send_buf.length() > 256)
    {
      send_buf = "";
    }
    if (c == '}')
    {
      TcpSendFrame(send_buf);
      int fds[kWsMaxClients];
      int n = ws_snapshot(fds);
      for (int i = 0; i < n; i++)
      {
        if (ws_send_text(fds[i], send_buf.c_str(), send_buf.length()) != ESP_OK)
        {
          Serial.printf("[WS] Send error to fd=%d, dropping\n", fds[i]);
          ws_drop(fds[i]);
        }
      }
      send_buf = "";
    }
  }

  // 2. Ping everyone once a second; drop clients that stop answering.
  unsigned long now = millis();
  if (now - ws_last_ping_ms > 1000)
  {
    ws_last_ping_ms = now;
    int fds[kWsMaxClients];
    int n = ws_snapshot(fds);
    for (int i = 0; i < n; i++)
    {
      bool stale = false;
      {
        WsLock lock;
        int k = ws_find_locked(fds[i]);
        stale = (k >= 0 && now - ws_clients[k].last_pong > kWsPongTimeoutMs);
      }
      if (stale)
      {
        Serial.printf("[WS] Ping timeout fd=%d\n", fds[i]);
        ws_drop(fds[i]);
        continue;
      }
      httpd_ws_frame_t ping;
      memset(&ping, 0, sizeof(ping));
      ping.type = HTTPD_WS_TYPE_PING;
      if (httpd_ws_send_frame_async(camera_httpd, fds[i], &ping) != ESP_OK)
      {
        ws_drop(fds[i]);
      }
    }
  }

  // 3. Stop-on-silence. A driver that sends keepalives (the car's own page) must keep
  //    sending them while the car is driving; a closed page, a sleeping phone or a lost
  //    Wi-Fi link would otherwise leave the last drive command running.
  bool silent = false;
  {
    WsLock lock;
    silent = ws_driver_fd >= 0 && ws_driver_keepalive && ws_driver_moving &&
             (millis() - ws_driver_last_frame_ms > kWsKeepaliveTimeoutMs);
    if (silent)
    {
      ws_driver_moving = false;
    }
  }
  if (silent)
  {
    Serial.println("[WS] Driver keepalive lost, stopping car");
    uno_stop();
  }

  // 4. Tell clients when roles change (also when the bridge connects or leaves).
  static String last_sig;
  String sig;
  {
    WsLock lock;
    int count = 0;
    for (int i = 0; i < kWsMaxClients; i++)
    {
      if (ws_clients[i].fd >= 0)
      {
        count++;
      }
    }
    sig = String(ws_driver_kind_locked()) + ":" + String(ws_driver_fd) + ":" + String(count);
  }
  if (ws_state_dirty || sig != last_sig)
  {
    ws_state_dirty = false;
    last_sig = sig;
    ws_broadcast_state();
  }
}

void startCameraServer()
{
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();

  httpd_uri_t drive_uri = {
      .uri = "/",
      .method = HTTP_GET,
      .handler = drive_page_handler,
      .user_ctx = NULL};

  httpd_uri_t index_uri = {
      .uri = "/camera",
      .method = HTTP_GET,
      .handler = index_handler,
      .user_ctx = NULL};

  httpd_uri_t status_uri = {
      .uri = "/status",
      .method = HTTP_GET,
      .handler = status_handler,
      .user_ctx = NULL};

  httpd_uri_t wifi_page_uri = {
      .uri = "/wifi",
      .method = HTTP_GET,
      .handler = wifi_page_handler,
      .user_ctx = NULL};

  httpd_uri_t wifi_status_uri = {
      .uri = "/wifi/status",
      .method = HTTP_GET,
      .handler = wifi_status_handler,
      .user_ctx = NULL};

  httpd_uri_t wifi_config_uri = {
      .uri = "/wifi/config",
      .method = HTTP_POST,
      .handler = wifi_config_handler,
      .user_ctx = NULL};

  httpd_uri_t wifi_forget_uri = {
      .uri = "/wifi/forget",
      .method = HTTP_POST,
      .handler = wifi_forget_handler,
      .user_ctx = NULL};

  httpd_uri_t cmd_uri = {
      .uri = "/control",
      .method = HTTP_GET,
      .handler = cmd_handler,
      .user_ctx = NULL};

  httpd_uri_t capture_uri = {
      .uri = "/capture",
      .method = HTTP_GET,
      .handler = capture_handler,
      .user_ctx = NULL};

  httpd_uri_t stream_uri = {
      .uri = "/stream",
      .method = HTTP_GET,
      .handler = stream_handler,
      .user_ctx = NULL};

  httpd_uri_t ws_uri = {
      .uri = "/ws",
      .method = HTTP_GET,
      .handler = ws_handler,
      .user_ctx = NULL,
      .is_websocket = true,
      .handle_ws_control_frames = true};

  // The default allows 8 URI handlers; this server registers more, and the ones past
  // the limit (the last is /ws) would silently not exist.
  config.max_uri_handlers = 16;
  // No LRU purge: it could evict the driver's socket to make room for a watcher.
  config.lru_purge_enable = false;
  config.close_fn = ws_close_fn;

  for (int i = 0; i < kWsMaxClients; i++)
  {
    ws_clients[i].fd = -1;
  }
  ws_mutex = xSemaphoreCreateMutex();

  Serial.printf("Starting web server on port: '%d'\n", config.server_port);
  if (httpd_start(&camera_httpd, &config) == ESP_OK)
  {
    httpd_uri_t *uris[] = {&drive_uri, &index_uri, &cmd_uri, &status_uri, &wifi_page_uri,
                           &wifi_status_uri, &wifi_config_uri, &wifi_forget_uri, &capture_uri, &ws_uri};
    for (httpd_uri_t *u : uris)
    {
      esp_err_t r = httpd_register_uri_handler(camera_httpd, u);
      if (r != ESP_OK)
      {
        Serial.printf("[HTTP] Failed to register %s: %d\n", u->uri, r);
      }
    }
  }
  config.close_fn = NULL; // the stream server has no WebSocket clients
  config.server_port += 1;
  config.ctrl_port += 1;
  Serial.printf("Starting stream server on port: '%d'\n", config.server_port);
  if (httpd_start(&stream_httpd, &config) == ESP_OK)
  {
    httpd_register_uri_handler(stream_httpd, &stream_uri);
  }
}
