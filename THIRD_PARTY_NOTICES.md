# Third-party notices

## AMY

`src/lib/patches/factory-sources.ts` holds the Juno-106 tone data and DX7 voices of the MD-7's
factory patches 0–255, taken from [AMY](https://github.com/shorepine/amy) (`amy/juno.py` and
`amy/default-dx7-patches.bin`) by `scripts/gen-patch-sources.ts`.

The sound library's AMY banks, `public/patch-library/amy/amy-01.syx` to `amy-28.syx`, hold
voices 128–1023 of the same `amy/default-dx7-patches.bin`, packed as DX7 bulk dumps by
`scripts/gen-patch-library.ts`.

```text
MIT License

Copyright (c) 2022 Brian Whitman and Daniel PW Ellis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## FM-1 factory presets

`public/patch-library/fm1/` holds the four bank files of
[fm1-factory-presets](https://github.com/KingParamount/fm1-factory-presets) (`banks/`), copied
unchanged by `scripts/gen-patch-library.ts`. Their author released them under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). As that repository's
licence says, the dedication covers the author's own capture and reassembly of the files; the voice
parameters come from Yamaha DX7 ROM and VRC cartridges and the community Dexed_cart 1.0
compilation, as M-VAVE selected and renamed them for the FM-1.

## Aquanode Soundscapes

`public/patch-library/aquanode/` holds eleven bank files from `dexed/Dexed Presets/` of
[aquanode-soundscapes](https://github.com/aquanodemusic/aquanode-soundscapes) by Aquanode, copied
unchanged by `scripts/gen-patch-library.ts`. They are released under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).

## Fonts

Chakra Petch, Sora and JetBrains Mono, in `src/assets/fonts/`, are under the SIL Open Font License
1.1. The copyright notices and licence text are in `src/assets/fonts/OFL.txt`.
