import { useReactFlow } from '@xyflow/react'
import { useEffect, useRef } from 'react'

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 2

/** Doublings per wheel pixel. */
const SENSITIVITY = 0.02
/** Ctrl + mouse wheel looks like a pinch but sends far larger steps. */
const MAX_STEP = 0.5

/**
 * Browsers report a touchpad pinch as a wheel event with ctrlKey set. React
 * Flow only speeds these up on macOS, which makes pinching crawl elsewhere.
 */
export function usePinchZoom() {
  const container = useRef<HTMLDivElement>(null)
  const { getViewport, setViewport } = useReactFlow()

  useEffect(() => {
    const element = container.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || (event.target as Element).closest('.react-flow__minimap')) return
      event.preventDefault()
      event.stopPropagation()
      const pixels = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 25)
      const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, -pixels * SENSITIVITY))
      const { x, y, zoom } = getViewport()
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * 2 ** step))
      // Keep whatever is under the pointer in place.
      const { left, top } = element.getBoundingClientRect()
      const pointer = { x: event.clientX - left, y: event.clientY - top }
      const ratio = next / zoom
      void setViewport({ x: pointer.x - (pointer.x - x) * ratio, y: pointer.y - (pointer.y - y) * ratio, zoom: next })
    }
    // Capturing gets here before React Flow; passive listeners cannot stop the page zoom.
    element.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => element.removeEventListener('wheel', onWheel, { capture: true })
  }, [getViewport, setViewport])

  return container
}
