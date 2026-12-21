/** Edits to a song, each returning a new one, following what the MD-7's own controls do. */
import {
  DEFAULT_VELOCITY,
  ticksPerStep,
  type SeqEvent,
  type SeqTrack,
  type Song,
} from '@/lib/sequencer/song'

export function setTrack(song: Song, track: number, change: Partial<SeqTrack>): Song {
  return { ...song, tracks: song.tracks.map((t, i) => (i === track ? { ...t, ...change } : t)) }
}

/** Takes out the key's event at a step, or adds one a step long, as a key press does on the unit. */
export function toggleEvent(song: Song, track: number, step: number, key: number): Song {
  const { events } = song.tracks[track]
  const others = events.filter((event) => event.step !== step || event.key !== key)
  if (others.length < events.length) return setTrack(song, track, { events: others })
  const added: SeqEvent = {
    step,
    key,
    tick: 0,
    duration: ticksPerStep(song),
    velocity: DEFAULT_VELOCITY,
    quantised: true,
  }
  return setTrack(song, track, { events: [...events, added] })
}

/** Takes every note off a step. */
export function clearStep(song: Song, track: number, step: number): Song {
  return setTrack(song, track, {
    events: song.tracks[track].events.filter((event) => event.step !== step),
  })
}

/** How many steps an event is heard over, counting the one it starts on. */
export function heldSteps(song: Song, event: SeqEvent): number {
  return Math.max(1, Math.ceil((event.tick + event.duration) / ticksPerStep(song)))
}
