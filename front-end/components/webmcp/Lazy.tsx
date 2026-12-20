'use client'
/**
 * WebMCP tool registrars, code-split. They only matter to an AI agent in the browser, yet each pulls in zod (~110 KB raw)
 * and the tool definitions — so nothing here may ship with a route's first load. Server pages mount these wrappers instead.
 */
import dynamic from 'next/dynamic'

export const LoginTools = dynamic(() => import('./LoginTools').then((m) => m.LoginTools), { ssr: false })
export const LobbyTools = dynamic(() => import('./LobbyTools').then((m) => m.LobbyTools), { ssr: false })
export const RoomLobbyTools = dynamic(() => import('./RoomLobbyTools').then((m) => m.RoomLobbyTools), { ssr: false })
export const GameTools = dynamic(() => import('./GameTools').then((m) => m.GameTools), { ssr: false })
