'use client'
/**
 * An advent window with a candle on its sill. The candle burns down through its hour bands as the night
 * passes; the closer the unlock, the wider the crack of light between the doors; at the unlock the candle
 * gutters to a wisp of smoke and the doors swing open on tomorrow.
 */
export type AdventCandleProps = {
  /** 0 = the wait just began, 1 = unlock time */
  progress: number
  /** doors open (tomorrow is here) */
  open: boolean
  /** the number on the brass plate (the tale-day that's waiting) */
  dayNumber: number
  /** what's behind the doors */
  glyph?: string
  width?: number
  /** hour bands on the candle (24h wait → 6 bands of 4 hours) */
  bands?: number
  className?: string
}

export function AdventCandle({ progress, open, dayNumber, glyph = '✨', width = 150, bands = 6, className = '' }: AdventCandleProps) {
  const p = Math.min(1, Math.max(0, progress))
  const left = open ? 0 : 1 - p
  // the doors begin to creak ajar in the last two hours (≈ last 8% of a day's wait)
  const ajar = open ? 0 : p > 0.92 ? Math.round(((p - 0.92) / 0.08) * 14) : 0
  return (
    <div
      className={`fbd-advent ${className}`}
      data-open={open}
      aria-hidden
      style={{ ['--w' as string]: `${width}px`, ['--p' as string]: p.toFixed(3), ['--ajar' as string]: ajar, ['--left' as string]: left.toFixed(3), ['--bands' as string]: bands }}
    >
      <div className="fbd-frame" />
      <div className="fbd-opening">
        <div className="fbd-behind"><span>{glyph}</span></div>
        <div className="fbd-leak" />
        <div className="fbd-door fbd-door-l"><span className="fbd-knob" /></div>
        <div className="fbd-door fbd-door-r"><span className="fbd-knob" /></div>
        <div className="fbd-plate">{dayNumber}</div>
      </div>
      <div className="fbd-sill" />
      <div className="fbd-candle-slot">
        {open || left <= 0.001 ? <span className="fbd-smoke" /> : (
          <span className="relative flex flex-col items-center">
            <span className="fbd-halo" />
            <span className="fbd-flame" />
          </span>
        )}
        <span className="fbd-wick" />
        <span className="fbd-wax">
          <span className="fbd-drip" style={{ left: '18%', height: 10, animationDelay: '-2s' }} />
          <span className="fbd-drip" style={{ left: '64%', height: 16, animationDelay: '-6s' }} />
        </span>
      </div>
    </div>
  )
}
