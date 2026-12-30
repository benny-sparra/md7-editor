# Record a sample in the browser

Status: built 2026-12-29. Item 9 of [unblocked-work.md](unblocked-work.md).

Record… beside Import… on the Samples screen records a microphone or an audio interface, saves the
take to the Library and opens it in the sample editor to trim. It needs no MD-7 and no firmware,
and is separate from the MD-7's own mic recording.

## 1. Decisions

- **When the microphone is asked for.** Never on load. Record… opens a dialog. If the browser has
  already allowed the microphone, the input comes on so the meter reads at once. If not, the dialog
  first says what is about to happen, and its Turn on input button brings up the browser's prompt.
- **Wording.** Browsers call every audio input a microphone, so the dialog says the prompt covers
  audio interfaces too, and that recordings stay in this browser. A closed prompt can be asked
  again; a blocked one says to allow it in the browser's site settings, or the computer's.
- **Input.** A list of the inputs the browser reports, starting with the last one used. Browsers
  don't name inputs until the microphone is allowed, so the list is disabled until then, and it is
  locked while a take is running.
- **Channels.** Stereo where the input has it. A mono synth in one socket of an audio interface
  arrives on one side only, so Left only and Right only record that side in mono. Mixing to mono is
  in the sample editor already.
- **Browser processing off.** Echo cancellation, noise suppression and automatic gain are asked to
  be off. They are made for calls and spoil instruments.
- **Level meter.** Peak level from −60 to 0 dBFS, a bar per channel, live before recording so the
  gain can be set. Reaching full scale lights a warning in words. Before recording it clears after
  two seconds, so turning the gain down shows; in a take it stays until the end.
- **No count-in.** The editor doesn't know the tempo, and every take opens in the editor to trim, so
  it's quicker to start early and cut the lead. Easy to add later.
- **No monitoring.** The input isn't played back: it would feed back through speakers, and
  interfaces do it better themselves.
- **Five minutes at most.** Long enough for a Turntable track, and about 115 MB of memory in stereo
  while recording. At the limit the take stops and is saved like any other.
- **Format.** 48 kHz, 16-bit, the MD-7's own, with dither. The import then stores it byte for byte.
  A 24-bit original would more than double the storage, and nothing reads it: the sample editor
  works from the MD-7 copy.
- **Name.** Take 1, Take 2 and so on, in a field that can be changed before or during the take. A
  name such as "kick" gives the sample its role, as for any import.

## 2. What can go wrong

| What happens                         | What the editor does                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Permission refused, or no input      | Says so, with Try again                                                                                  |
| Input in use by another program      | Says so, with Try again                                                                                  |
| Input unplugged in a take            | Ends the take there, saves it, and says why it stopped                                                   |
| Input unplugged before a take        | Says so, with Try again                                                                                  |
| Tab hidden in a take                 | Keeps recording, so the sound can come from another program                                              |
| Tab closed or reloaded in a take     | The browser asks first. Leaving loses the take: an unfinished take isn't written to storage              |
| Browser's Back button in a take      | The dialog and the take carry on over the other screen                                                   |
| Dialog closed in a take              | Asks before discarding                                                                                   |
| Storage full, or any failure to save | Keeps the take in the dialog, with Try again and Download take. Closing the dialog or the tab asks first |

The microphone is let go as soon as a take ends, the dialog closes, or the input fails, including
when the dialog closes while the browser's prompt is still up.

## 3. How it fits together

- `src/lib/record/capture-processor.js`: the `AudioWorklet`. It only batches samples and posts them.
  It is plain JavaScript served as a file of its own, because the Content Security Policy allows
  scripts from this origin only (no `data:` or `blob:` URLs).
- `src/lib/record/browser-inputs.ts`: `getUserMedia`, the device list and the audio graph, with
  browser errors turned into codes.
- `src/lib/record/recorder.ts`: the states of a recording, tested with a fake input.
- `src/lib/record/take.ts` and `level.ts`: the samples of a take and its WAV, and the meter's maths.
- `src/components/samples/record-dialog.tsx`: the dialog. It lives in `ImportScope`, around the
  screens, and a finished take goes through `useImport` like a file.

`public/_headers` allows `microphone=(self)`. Without it the browser refuses the microphone without
asking.
