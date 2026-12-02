/*
 * Host stub: the one piece of AMY's global state that wave_parse_header's helpers read, the file
 * read hook (`amy_global.config.amy_external_fread_hook`, main/amy/amy.h).
 */
#pragma once
#include <stdint.h>

typedef struct {
  struct {
    uint32_t (*amy_external_fread_hook)(uint32_t fptr, uint8_t *bytes, uint32_t len);
  } config;
} harness_amy_global_t;

extern harness_amy_global_t amy_global;
