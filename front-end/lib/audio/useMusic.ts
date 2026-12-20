'use client'
import { useEffect, useSyncExternalStore } from 'react'
import { music, type AmbientKind, type MusicState, type MusicTrack } from './music'

/**
 * Switch the background music (and optionally ambience) when the component mounts / when args change.
 * Pass `null` as track to leave the current music untouched. `ambient` undefined = leave as is, null = stop.
 */
export function useMusic(track: MusicTrack | null, ambient?: AmbientKind | null, opts?: { fade?: number }) {
  const fade = opts?.fade
  useEffect(() => {
    if (track) music.play(track, fade === undefined ? undefined : { fade })
  }, [track, fade])
  useEffect(() => {
    if (ambient !== undefined) music.ambient(ambient)
  }, [ambient])
}

/** Subscribe to music volume / mute / track state. */
export function useMusicState(): MusicState {
  return useSyncExternalStore(music.subscribe, music.getState, music.getServerState)
}
