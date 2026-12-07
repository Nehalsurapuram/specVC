"use client"

import { useEffect, useRef, useState } from "react"

import { mountRover } from "./rover"

/** The interactive 3D rover canvas, with a static badge if no graphics context is available. Shared by the landing page and sign-in. */
export function RoverStage({ className, canvasClassName, fallbackClassName }: { className: string; canvasClassName: string; fallbackClassName: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      return mountRover(canvas)
    } catch (error) {
      console.warn("3D rover unavailable:", error)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true)
    }
  }, [])

  return (
    <div className={className}>
      {failed ? (
        <div className={fallbackClassName} aria-hidden>
          W<span>!</span>
        </div>
      ) : (
        <canvas ref={canvasRef} className={canvasClassName} tabIndex={0} role="img" aria-label="Interactive yellow 3D rover. Drag or use the arrow keys to turn it." />
      )}
    </div>
  )
}
