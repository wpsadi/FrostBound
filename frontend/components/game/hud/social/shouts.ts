'use client'
/**
 * Friend moments over the EXISTING protocol (no new message types):
 *
 * - A "shout" is an ordinary chat line in a fixed, human-readable shape, so it reads fine in the chat log and
 *   in the speech bubble over the sender's head, but every client can also recognise it and play the moment:
 *     🎉 Three cheers for Mira!          → hearts float up from Mira's gift tag (everyone sees it; Mira hears a cheer)
 *     🎉 Three cheers for Mira & Bram!
 *     👋 Waving hello to Mira!           → a little wave bursts off Mira's tag
 *   Each shout is paired with an `emote` so the sender's avatar celebrates in the world too.
 * - `tagFx(username, kind)` animates every visible gift tag / portrait marked `data-fb-tag="<username>"`
 *   (pure DOM + Web Animations, self-cleaning, honours prefers-reduced-motion).
 */
import { send } from '@/lib/net'
import { useGame } from '@/lib/store'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'

export type ShoutKind = 'cheer' | 'wave'
export type Shout = { kind: ShoutKind; targets: string[] }

const CHEER_RE = /^🎉 Three cheers for (.+)!$/u
const WAVE_RE = /^👋 Waving hello to (.+)!$/u

const joinNames = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`)
export const cheerText = (names: string[]) => `🎉 Three cheers for ${joinNames(names)}!`
export const waveText = (name: string) => `👋 Waving hello to ${name}!`

/** Recognise a shout; `members` (usernames) guards against matching ordinary chat that happens to look alike. */
export function parseShout(text: string, members?: readonly string[]): Shout | null {
  const t = text.trim()
  const c = CHEER_RE.exec(t)
  const w = c ? null : WAVE_RE.exec(t)
  const raw = c?.[1] ?? w?.[1]
  if (!raw) return null
  const targets = raw.split(/, | & /).map((s) => s.trim()).filter(Boolean)
  const ok = members ? targets.filter((n) => members.includes(n)) : targets
  return ok.length ? { kind: c ? 'cheer' : 'wave', targets: ok } : null
}

function emoteLocally(emoji: string) {
  send({ t: 'emote', emoji })
  const g = useGame.getState()
  const me = g.room?.you.username
  if (me) useGame.setState({ emotes: { ...g.emotes, [me]: { emoji, at: Date.now() } } })
}

export function sendCheer(names: string[]) {
  if (!names.length) return
  emoteLocally('🎉')
  send({ t: 'chat', text: cheerText(names) })
}

export function sendWave(name: string) {
  emoteLocally('👋')
  send({ t: 'chat', text: waveText(name) })
}

// ───────────── tag effects ─────────────

export type TagFx = 'hearts' | 'wave' | 'swing' | 'glow'

function tagEls(u: string): HTMLElement[] {
  if (typeof document === 'undefined') return []
  const sel = `[data-fb-tag="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(u) : u.replace(/"/g, '\\"')}"]`
  return Array.from(document.querySelectorAll<HTMLElement>(sel)).filter((el) => el.getClientRects().length > 0)
}

function cssGlow() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--glow').trim()
  return v || '#ffd68a'
}

/** a few hearts that drift up off an element like warm breath on a cold day */
export function floatHearts(at: { x: number; y: number }, glyphs: readonly string[], n = 6) {
  if (typeof document === 'undefined' || prefersReducedMotion()) return
  for (let i = 0; i < n; i++) {
    const el = document.createElement('span')
    el.setAttribute('aria-hidden', 'true')
    el.textContent = glyphs[i % glyphs.length]!
    const size = 13 + Math.random() * 9
    Object.assign(el.style, {
      position: 'fixed', left: `${at.x + (Math.random() - 0.5) * 36}px`, top: `${at.y}px`, zIndex: '9999', pointerEvents: 'none',
      fontSize: `${size}px`, lineHeight: '1', textShadow: '0 0 8px rgba(255,180,200,.8)', opacity: '0',
    })
    document.body.appendChild(el)
    const sway = (Math.random() - 0.5) * 30
    const rise = 60 + Math.random() * 50
    const a = el.animate(
      [
        { transform: 'translate(-50%, 0) scale(.4)', opacity: 0 },
        { transform: `translate(calc(-50% + ${sway * 0.4}px), -${rise * 0.3}px) scale(1.1)`, opacity: 1, offset: 0.25 },
        { transform: `translate(calc(-50% - ${sway * 0.5}px), -${rise * 0.65}px) scale(1)`, opacity: 0.95, offset: 0.6 },
        { transform: `translate(calc(-50% + ${sway}px), -${rise}px) scale(.8)`, opacity: 0 },
      ],
      { duration: 1500 + Math.random() * 700, delay: i * 110, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'forwards' },
    )
    a.onfinish = () => el.remove()
    a.oncancel = () => el.remove()
  }
}

/**
 * Play a moment on a friend's gift tag(s). Returns false when no tag is visible (e.g. the friends list is
 * hidden on a narrow screen) so the caller can fall back to something else.
 */
export function tagFx(u: string, kind: TagFx): boolean {
  const els = tagEls(u)
  if (!els.length) return false
  const still = prefersReducedMotion()
  for (const el of els) {
    const r = el.getBoundingClientRect()
    const top = { x: r.left + Math.min(r.width / 2, 40), y: r.top + 4 }
    switch (kind) {
      case 'hearts':
        burst(el, { glyphs: ['❤', '💛', '✦', '💖'], count: 10, spread: 46, size: 15, colors: ['#ff6b81', '#ffd68a', '#ff9ec7', '#fff7e0'] })
        if (!still) {
          floatHearts(top, ['💖', '❤️', '💛', '💗'])
          el.animate([{ scale: 1 }, { scale: 1.08 }, { scale: 0.98 }, { scale: 1 }], { duration: 650, easing: 'ease-out' })
        }
        break
      case 'wave':
        burst(el, { glyphs: ['👋', '✦', '❄'], count: 6, spread: 36, size: 15 })
        if (!still) el.animate([{ rotate: '0deg' }, { rotate: '-4deg' }, { rotate: '4deg' }, { rotate: '-2deg' }, { rotate: '0deg' }], { duration: 700, easing: 'ease-in-out' })
        break
      case 'swing':
        burst(el, { glyphs: ['✦', '❄', '🔔'], count: 7, spread: 38, size: 13 })
        if (!still) {
          // the gift tag is hung up on its string: it drops in from the nail, swings, and settles
          el.animate(
            [
              { transformOrigin: '8px 50%', rotate: '-24deg', translate: '-14px -18px', opacity: 0.2 },
              { transformOrigin: '8px 50%', rotate: '12deg', translate: '0 0', opacity: 1, offset: 0.35 },
              { transformOrigin: '8px 50%', rotate: '-7deg', offset: 0.6 },
              { transformOrigin: '8px 50%', rotate: '3deg', offset: 0.82 },
              { transformOrigin: '8px 50%', rotate: '0deg' },
            ],
            { duration: 1400, easing: 'ease-out' },
          )
        }
        break
      case 'glow': {
        const g = cssGlow()
        const base = getComputedStyle(el).boxShadow
        const b = base && base !== 'none' ? `${base}, ` : ''
        burst(el, { glyphs: ['🔥', '✦', '✧'], count: 5, spread: 30, size: 12, colors: [g, '#fff'] })
        el.animate(
          [
            { boxShadow: `${b}0 0 0 0 transparent` },
            { boxShadow: `${b}0 0 0 3px ${g}, 0 0 26px 6px ${g}`, offset: 0.3 },
            { boxShadow: `${b}0 0 0 2px ${g}, 0 0 18px 3px ${g}`, offset: 0.7 },
            { boxShadow: `${b}0 0 0 0 transparent` },
          ],
          { duration: still ? 1200 : 2200, easing: 'ease-in-out' },
        )
        break
      }
    }
  }
  return true
}
