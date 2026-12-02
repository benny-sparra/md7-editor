/*
 * Runs the MD-7 sound-engine firmware's own manifest and WAV code on the host and prints what it
 * concluded as JSON on stdout (firmware log lines go to stderr). See README.md.
 *
 *   harness load-info <card-dir>   restore load_info.json, print the kit and slot records
 *   harness write-info <card-dir>  restore, then rewrite load_info.json with the firmware's writer
 *                                  and print the file it wrote
 *   harness wav <file>             run both firmware WAV header parsers on one file
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "esp_err.h"
#include "load_info.h"
#include "sd_card_bridge.h"
#include "sdcard.h"
#include "amy.h"

#undef fopen /* The harness opens host paths directly. */

/* ── Firmware WAV parsers, extracted verbatim by extract.sh ── */
#include "wav_parse_stream.inc"

harness_amy_global_t amy_global;
#include "wave_parse_header.inc"

/* AMY reads files through handles; the harness has exactly one open file at a time. */
static FILE *s_amy_file;

static uint32_t amy_fread(uint32_t handle, uint8_t *bytes, uint32_t len)
{
  (void)handle;
  return (uint32_t)fread(bytes, 1, len, s_amy_file);
}

/* ── Output helpers ── */
static int print_json(cJSON *root)
{
  char *text = cJSON_PrintUnformatted(root);
  cJSON_Delete(root);
  if (!text) return 1;
  puts(text);
  free(text);
  return 0;
}

static int usage(void)
{
  fputs("usage: harness load-info|write-info <card-dir>\n"
        "       harness wav <file>\n",
        stderr);
  return 2;
}

/* ── Commands ── */
static int cmd_load_info(const char *card)
{
  sdcard_set_root(card);
  load_info_restore();

  cJSON *root = cJSON_CreateObject();
  cJSON_AddBoolToObject(root, "ready", load_info_ready());

  uint16_t kit[LI_KIT_KEYS];
  load_info_get_kit(kit);
  cJSON *kit_j = cJSON_AddArrayToObject(root, "kit");
  for (int i = 0; i < LI_KIT_KEYS; i++) cJSON_AddItemToArray(kit_j, cJSON_CreateNumber(kit[i]));

  uint16_t slots[LI_SLOT_COUNT];
  int count = load_info_list_slots(slots, LI_SLOT_COUNT);
  cJSON *slots_j = cJSON_AddArrayToObject(root, "slots");
  for (int i = 0; i < count; i++) {
    char file[SD_MAX_FILENAME];
    uint32_t start = 0, end = 0, rate = 0, frames = 0, duration = 0;
    uint8_t channels = 0, mode = 0;
    int16_t base = 0, fine = 0;
    load_info_get_file(slots[i], file, sizeof(file));
    load_info_get_trim(slots[i], &start, &end);
    load_info_get_format(slots[i], &rate, &channels, &frames, &duration);
    load_info_get_pitch(slots[i], &mode, &base, &fine);

    cJSON *slot = cJSON_CreateObject();
    cJSON_AddNumberToObject(slot, "slot", slots[i]);
    cJSON_AddStringToObject(slot, "file", file);
    cJSON_AddNumberToObject(slot, "start", start);
    cJSON_AddNumberToObject(slot, "end", end);
    cJSON_AddNumberToObject(slot, "sample_rate_hz", rate);
    cJSON_AddNumberToObject(slot, "channels", channels);
    cJSON_AddNumberToObject(slot, "frames", frames);
    cJSON_AddNumberToObject(slot, "duration_ms", duration);
    cJSON *pitch = cJSON_AddObjectToObject(slot, "pitch");
    cJSON_AddStringToObject(pitch, "mode",
                            mode == LOAD_INFO_PITCH_KEY_TRACK ? "key-track" : "original");
    cJSON_AddNumberToObject(pitch, "base_note", base);
    cJSON_AddNumberToObject(pitch, "fine_cents", fine);
    cJSON_AddItemToArray(slots_j, slot);
  }
  return print_json(root);
}

static int cmd_write_info(const char *card)
{
  sdcard_set_root(card);
  load_info_restore();

  /* load_info_write_json is static; load_info_set_kit is the public path to it. Setting the kit
   * it already holds changes nothing (restore sanitised it the same way). */
  uint16_t kit[LI_KIT_KEYS];
  load_info_get_kit(kit);
  if (!load_info_set_kit(kit)) {
    fputs("harness: the firmware failed to write load_info.json\n", stderr);
    return 1;
  }

  char path[4096];
  snprintf(path, sizeof(path), "%s/load_info.json", card);
  FILE *f = fopen(path, "rb");
  if (!f) return 1;
  char buf[4096];
  size_t n;
  while ((n = fread(buf, 1, sizeof(buf), f)) > 0) fwrite(buf, 1, n, stdout);
  fclose(f);
  return 0;
}

static int cmd_wav(const char *path)
{
  cJSON *root = cJSON_CreateObject();

  /* Board C slot probe (CMD_SLOT_SET) and waveform view. */
  FILE *f = fopen(path, "r");
  if (!f) {
    perror(path);
    cJSON_Delete(root);
    return 1;
  }
  uint32_t off = 0, size = 0, rate = 0;
  uint8_t ch = 0;
  esp_err_t probe_err = wav_parse_stream(f, &off, &size, &rate, &ch);
  fclose(f);
  cJSON *probe = cJSON_AddObjectToObject(root, "probe");
  cJSON_AddBoolToObject(probe, "ok", probe_err == ESP_OK);
  if (probe_err == ESP_OK) {
    cJSON_AddNumberToObject(probe, "sample_rate_hz", rate);
    cJSON_AddNumberToObject(probe, "channels", ch);
    cJSON_AddNumberToObject(probe, "data_offset", off);
    cJSON_AddNumberToObject(probe, "data_bytes", size);
    /* As sd_card_probe_wav computes it (sd_card_bridge.cpp:501). */
    cJSON_AddNumberToObject(probe, "frames", size / ((uint32_t)ch * 2U));
  }

  /* AMY loader, used by every playback path. */
  s_amy_file = fopen(path, "r");
  if (!s_amy_file) {
    cJSON_Delete(root);
    return 1;
  }
  amy_global.config.amy_external_fread_hook = amy_fread;
  wave_info_t info = {0};
  uint32_t data_bytes = 0, data_offset = 0;
  int amy_ok = wave_parse_header(1, &info, &data_bytes, &data_offset);
  fclose(s_amy_file);
  s_amy_file = NULL;
  cJSON *amy = cJSON_AddObjectToObject(root, "amy");
  cJSON_AddBoolToObject(amy, "ok", amy_ok != 0);
  if (amy_ok) {
    cJSON_AddNumberToObject(amy, "sample_rate_hz", info.sample_rate);
    cJSON_AddNumberToObject(amy, "channels", info.channels);
    cJSON_AddNumberToObject(amy, "data_offset", data_offset);
    cJSON_AddNumberToObject(amy, "data_bytes", data_bytes);
    /* As pcm.c computes it (main/amy/pcm.c:548-550). */
    cJSON_AddNumberToObject(amy, "frames", data_bytes / (info.channels * 2U));
  }
  return print_json(root);
}

int main(int argc, char **argv)
{
  if (argc != 3) return usage();
  if (strcmp(argv[1], "load-info") == 0) return cmd_load_info(argv[2]);
  if (strcmp(argv[1], "write-info") == 0) return cmd_write_info(argv[2]);
  if (strcmp(argv[1], "wav") == 0) return cmd_wav(argv[2]);
  return usage();
}
