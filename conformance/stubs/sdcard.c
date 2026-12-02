/* Host stub: see sdcard.h. Built without the redirect macros. */
#include <stdio.h>
#include <string.h>

#include "esp_err.h"

#define SDCARD_PREFIX "/sdcard"

static char s_root[4096] = ".";

void sdcard_set_root(const char *root)
{
  snprintf(s_root, sizeof(s_root), "%s", root);
}

/* Maps "/sdcard/x" to "<root>/x"; any other path is used as is. */
static const char *host_path(const char *path, char *buf, size_t size)
{
  size_t prefix = strlen(SDCARD_PREFIX);
  if (strncmp(path, SDCARD_PREFIX, prefix) != 0 || (path[prefix] != '/' && path[prefix] != '\0'))
    return path;
  snprintf(buf, size, "%s%s", s_root, path + prefix);
  return buf;
}

FILE *sdcard_fopen(const char *path, const char *mode)
{
  char buf[4096];
  return fopen(host_path(path, buf, sizeof(buf)), mode);
}

int sdcard_rename(const char *from, const char *to)
{
  char a[4096], b[4096];
  return rename(host_path(from, a, sizeof(a)), host_path(to, b, sizeof(b)));
}

int sdcard_remove(const char *path)
{
  char buf[4096];
  return remove(host_path(path, buf, sizeof(buf)));
}

const char *esp_err_to_name(esp_err_t code)
{
  switch (code) {
  case ESP_OK: return "ESP_OK";
  case ESP_FAIL: return "ESP_FAIL";
  case ESP_ERR_NO_MEM: return "ESP_ERR_NO_MEM";
  case ESP_ERR_INVALID_ARG: return "ESP_ERR_INVALID_ARG";
  case ESP_ERR_INVALID_SIZE: return "ESP_ERR_INVALID_SIZE";
  case ESP_ERR_NOT_FOUND: return "ESP_ERR_NOT_FOUND";
  default: return "ESP_ERR_UNKNOWN";
  }
}
