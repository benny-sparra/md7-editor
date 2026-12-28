/**
 * Plays the active Set's pads from Home's welcome, by pointer, button or computer key. A short
 * sample plays to its end, so a click isn't clipped; a longer one stops when its pad is let go, as
 * on the MD-7.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useComputerKeys } from '@/hooks/use-computer-keys'
import { useKit } from '@/hooks/use-kit'
import { useKitPlayer } from '@/hooks/use-kit-player'
import type { SetController } from '@/hooks/use-set'

/** The longest sample that plays out after its pad is let go. */
const PLAYS_OUT_S = 2
/** How long a press lasts when there's no letting go, as from a screen reader. */
const TAP_MS = PLAYS_OUT_S * 1000
const VELOCITY = 110

export function useHeroPads(
  set: SetController,
  onStrike: (key: number, showLetters: boolean) => void,
) {
  const { pads } = useKit(set).state
  const { source, wav, files } = set.state
  // Decoding waits for the first press, so opening Home reads and starts nothing.
  const [pressed, setPressed] = useState(false)
  const { error, actions } = useKitPlayer(source, pads, pressed, files)
  const { noteOn, noteOff } = actions
  const taps = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  /** Without a keyboard to hand (`showLetters` false), the pads' letters would mean nothing. */
  const press = useCallback(
    (key: number, showLetters = true) => {
      if (!pads[key]?.record) return
      clearTimeout(taps.current.get(key))
      setPressed(true)
      onStrike(key, showLetters)
      noteOn(key, VELOCITY)
    },
    [pads, onStrike, noteOn],
  )
  const release = useCallback(
    (key: number) => {
      const info = wav.get(pads[key]?.record?.file.toLowerCase() ?? '')
      if (info && info.frames / info.sampleRate > PLAYS_OUT_S) noteOff(key)
    },
    [pads, wav, noteOff],
  )
  /** A press that lets itself go. */
  const tap = useCallback(
    (key: number) => {
      press(key, false)
      taps.current.set(
        key,
        setTimeout(() => release(key), TAP_MS),
      )
    },
    [press, release],
  )
  useEffect(() => {
    const waiting = taps.current
    return () => waiting.forEach((timer) => clearTimeout(timer))
  }, [])

  const { held, label } = useComputerKeys(press)
  const before = useRef(held)
  useEffect(() => {
    for (const key of before.current) if (!held.includes(key)) release(key)
    before.current = held
  }, [held, release])

  const playable = useMemo(() => pads.map((pad) => pad.record !== null), [pads])
  return { pads, playable, error, press, release, tap, label }
}
