/* Host stub: ESP-IDF log macros print to stderr, so the harness's JSON on stdout stays clean. */
#pragma once
#include <stdio.h>

#define HARNESS_LOG(level, tag, fmt, ...) \
  fprintf(stderr, level " (%s) " fmt "\n", tag, ##__VA_ARGS__)
#define ESP_LOGE(tag, fmt, ...) HARNESS_LOG("E", tag, fmt, ##__VA_ARGS__)
#define ESP_LOGW(tag, fmt, ...) HARNESS_LOG("W", tag, fmt, ##__VA_ARGS__)
#define ESP_LOGI(tag, fmt, ...) HARNESS_LOG("I", tag, fmt, ##__VA_ARGS__)
#define ESP_LOGD(tag, fmt, ...) HARNESS_LOG("D", tag, fmt, ##__VA_ARGS__)
