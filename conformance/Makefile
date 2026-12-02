# Builds the firmware conformance harness with the system C compiler. Run ./fetch.sh first.

CC ?= cc
CFLAGS ?= -O1 -g
WARN := -Wall -Wextra -Wno-unused-parameter -Wno-unused-function -Wno-sign-compare

VENDOR := vendor
BUILD := build
FIRMWARE := $(VENDOR)/firmware/main
INCLUDES := -Istubs -I$(FIRMWARE) -I$(VENDOR)/cJSON -I$(VENDOR)/extracted

HARNESS := $(BUILD)/harness

all: $(HARNESS)

$(HARNESS): harness.c $(BUILD)/load_info.o $(BUILD)/cJSON.o $(BUILD)/sdcard.o \
		$(VENDOR)/extracted/wav_parse_stream.inc $(VENDOR)/extracted/wave_parse_header.inc \
		$(wildcard stubs/*.h) | $(BUILD)
	$(CC) $(CFLAGS) $(WARN) $(INCLUDES) -o $@ harness.c $(filter %.o,$^)

# The firmware's manifest code, unmodified, with /sdcard redirected to a host folder.
$(BUILD)/load_info.o: $(FIRMWARE)/load_info.c $(wildcard stubs/*.h stubs/freertos/*.h) | $(BUILD)
	$(CC) $(CFLAGS) $(WARN) $(INCLUDES) -include stubs/sdcard.h -c -o $@ $<

$(BUILD)/cJSON.o: $(VENDOR)/cJSON/cJSON.c | $(BUILD)
	$(CC) $(CFLAGS) -I$(VENDOR)/cJSON -c -o $@ $<

$(BUILD)/sdcard.o: stubs/sdcard.c stubs/esp_err.h | $(BUILD)
	$(CC) $(CFLAGS) $(WARN) -Istubs -c -o $@ $<

$(FIRMWARE)/load_info.c $(VENDOR)/cJSON/cJSON.c:
	@echo "Missing $@: run conformance/fetch.sh first." >&2
	@exit 1

$(VENDOR)/extracted/%.inc:
	@echo "Missing $@: run conformance/fetch.sh first." >&2
	@exit 1

$(BUILD):
	mkdir -p $@

clean:
	rm -rf $(BUILD)

.PHONY: all clean
