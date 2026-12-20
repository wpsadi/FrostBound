/**
 * Read-only mirror of the village renderer's adaptive quality level (0 = full, 1 = lower resolution,
 * 2 = fog/aurora dropped). Tiny and Pixi-free on purpose, so the mini-games can read it (e.g. to
 * pick the 2D "paper" stations on a struggling device) without pulling the engine into their chunk.
 */
let level = 0
export const getWorldQuality = (): number => level
export function setWorldQuality(l: number) { level = l }
