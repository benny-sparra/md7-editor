import { useEffect } from 'react'

/** One turn of the header's slow platter (`--animate-platter-slow`), in milliseconds. */
const TURN_MS = 5400
/** Redraws per second: smooth enough at 16px, and browsers drop background tabs to one anyway. */
const FRAME_MS = 100

/**
 * `public/favicon.svg` with its tick turned `angle` degrees clockwise from where it rests. Keep the
 * two drawings the same.
 */
export function faviconSvg(angle: number) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0c0c0d"/>' +
    '<circle cx="32" cy="32" r="22" fill="none" stroke="#f4f1ea" stroke-width="4"/>' +
    `<line x1="36" y1="25.1" x2="40" y2="18.1" stroke="#ff5a1f" stroke-width="6" stroke-linecap="round" transform="rotate(${angle.toFixed(1)} 32 32)"/>` +
    '</svg>'
  )
}

/**
 * Turns the tab's favicon like the header's platter while the MD-7 is connected. Chromium shows
 * SVG favicons as still images, so the icon is redrawn on a timer. It rests under reduced motion,
 * and goes back to the static file when the link drops.
 */
export function useTurningFavicon(turning: boolean) {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!turning || !link) return
    const resting = link.href
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let timer: ReturnType<typeof setInterval> | undefined

    const draw = () => {
      const angle = ((performance.now() % TURN_MS) / TURN_MS) * 360
      link.href = `data:image/svg+xml,${encodeURIComponent(faviconSvg(angle))}`
    }
    const update = () => {
      clearInterval(timer)
      timer = undefined
      if (motion?.matches) {
        link.href = resting
        return
      }
      draw()
      timer = setInterval(draw, FRAME_MS)
    }

    update()
    motion?.addEventListener('change', update)
    return () => {
      motion?.removeEventListener('change', update)
      clearInterval(timer)
      link.href = resting
    }
  }, [turning])
}
