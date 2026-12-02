/*
 * Host stub: redirects the firmware's file I/O on "/sdcard/..." to a folder on this computer.
 * Force-included (`-include`) into the firmware sources, after <stdio.h>, so their fopen, rename
 * and remove calls go through these wrappers.
 */
#pragma once
#include <stdio.h>

/* The host folder standing in for /sdcard. Set before calling into the firmware. */
void sdcard_set_root(const char *root);

FILE *sdcard_fopen(const char *path, const char *mode);
int sdcard_rename(const char *from, const char *to);
int sdcard_remove(const char *path);

#define fopen sdcard_fopen
#define rename sdcard_rename
#define remove sdcard_remove
