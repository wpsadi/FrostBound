'use client'
import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * Accessibility helpers shared by the HUD's crafted components.
 *
 * - `prefersReducedMotion()` — true when the OS asks for less motion OR the player ticked
 *   "Reduce motion" in the music box (that sets <html data-motion="reduce">). Use it before any JS-driven
 *   animation (particle bursts, smooth scrolls, camera nudges…).
 * - `useDialog(ref, onClose)` — the modal contract: focus moves in, Tab is trapped, Escape closes only the
 *   TOPMOST dialog, and focus goes back to whatever opened it.
 */
export function prefersReducedMotion() {
  if (typeof window === 'undefined') return false
  if (document.documentElement.dataset.motion === 'reduce') return true
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/** 'smooth' unless the player prefers less motion. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth')

const FOCUSABLE = [
  'a[href]', 'area[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'iframe', 'audio[controls]', 'video[controls]',
  '[contenteditable]:not([contenteditable="false"])', '[tabindex]:not([tabindex="-1"])',
].join(',')

/** Tabbable descendants, in DOM order, skipping hidden / inert ones. */
export function focusables(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[inert]') && el.getClientRects().length > 0,
  )
}

/** open dialogs, oldest first — only the last one answers Escape / traps Tab */
const stack: symbol[] = []

export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })
  // read during the first render, before an autoFocus child steals focus in the commit phase
  const [opener] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)))
  useEffect(() => {
    const me = Symbol('dialog')
    stack.push(me)
    const box = ref.current
    if (box && !box.contains(document.activeElement)) box.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !box) return
      const active = document.activeElement as HTMLElement | null
      // a non-modal popover (e.g. the music box) keeps its own Tab order
      if (active && !box.contains(active) && active.closest('[role="dialog"]')) return
      const list = focusables(box)
      if (!list.length) { e.preventDefault(); box.focus({ preventScroll: true }); return }
      const first = list[0]!
      const last = list[list.length - 1]!
      if (!active || !box.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return }
      if (e.shiftKey && (active === first || active === box)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      const i = stack.indexOf(me)
      if (i >= 0) stack.splice(i, 1)
      if (opener && opener !== document.body && opener.isConnected) opener.focus?.({ preventScroll: true })
    }
  }, [ref, opener])
}
