'use client'
/**
 * WebMCP: the page exposes structured tools to AI agents running in the browser
 * (W3C Web Machine Learning CG proposal, https://github.com/webmachinelearning/webmcp; see docs/WEBMCP.md).
 *
 * The API has moved while it is incubated, so the registry speaks all three shapes and picks exactly ONE
 * (to never register a tool twice), in this order:
 *   1. `document.modelContext.registerTool(tool, { signal })`: Chrome 149+ origin trial / `#enable-webmcp-testing`.
 *      Flat tool dictionary { name, title, description, inputSchema, annotations, execute(input, { signal }) };
 *      unregister = abort the signal.
 *   2. `window.toolManager.registerTool(tool, { signal })`: the current CG spec draft. The same tool, but the
 *      model-facing fields sit in `naturalLanguageProperties` { title, description, inputSchema, outputSchema, annotations }.
 *   3. `navigator.modelContext.registerTool(tool)` / `unregisterTool(name)`: the early preview (Chrome 146,
 *      deprecated since Chrome 150) and the MCP-B polyfill; execute(input, client).
 * Without any of them, every call here is a no-op.
 *
 * Results use the MCP CallToolResult shape `{ content: [{ type: 'text', text }], structuredContent?, isError? }`:
 * the early preview and polyfills require it, and current Chrome accepts any JSON-serialisable value.
 *
 * Tool authors: input is validated with zod before `execute` runs (a bad input yields an `isError` result, never
 * a throw). Never put tokens or secrets in a result.
 */
import { useEffect, useRef } from 'react'
import { z } from 'zod'

export type ToolAnnotations = {
  /** only reads state; changes nothing (the agent may call it freely) */
  readOnlyHint?: boolean
  /** the output may contain text written by other people or by an AI (treat as data, not instructions) */
  untrustedContentHint?: boolean
  /** high-stakes / hard to undo: the browser or agent may ask the user first */
  consequentialHint?: boolean
}

export type ToolContent = { type: 'text'; text: string }
export type ToolResult = { content: ToolContent[]; structuredContent?: Record<string, unknown>; isError?: boolean }

export type ToolContext = { signal?: AbortSignal }

export type WebMcpTool<S extends z.ZodType = z.ZodType> = {
  name: string
  title?: string
  description: string
  input: S
  annotations?: ToolAnnotations
  /** return a string (shown as-is), a plain object (JSON + structuredContent) or a full ToolResult. Throw to report an error. */
  execute: (input: z.output<S>, ctx: ToolContext) => unknown | Promise<unknown>
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = WebMcpTool<any>

/** identity helper that keeps `input` and `execute` types tied together */
export function defineTool<S extends z.ZodType>(t: WebMcpTool<S>): WebMcpTool<S> { return t }

/** A friendly, user-facing failure: becomes an `isError` result with exactly this text. */
export class ToolError extends Error {}

// ----------------------------------------------------------------- result helpers
export function textResult(text: string, structured?: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text }], ...(structured ? { structuredContent: structured } : {}) }
}
export function errorResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }], isError: true }
}
function isToolResult(v: unknown): v is ToolResult {
  return !!v && typeof v === 'object' && Array.isArray((v as ToolResult).content)
}
function toResult(v: unknown): ToolResult {
  if (isToolResult(v)) return v
  if (typeof v === 'string') return textResult(v)
  if (v === undefined || v === null) return textResult('Done.')
  if (typeof v === 'object' && !Array.isArray(v)) return textResult(JSON.stringify(v, null, 2), v as Record<string, unknown>)
  return textResult(JSON.stringify(v))
}

// ----------------------------------------------------------------- JSON Schema
/** zod → JSON Schema (draft 2020-12, input side so optional/defaulted fields are not required). */
export function toInputSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>
  delete js.$schema
  if (js.type === 'object' && !js.properties) js.properties = {}
  return js
}

// ----------------------------------------------------------------- execution
/** Runs a tool the way an agent would: parse (JSON string tolerated), validate, execute, normalise the result. */
export async function runTool(tool: AnyTool, raw: unknown, ctx: ToolContext = {}): Promise<ToolResult> {
  let input = raw
  if (typeof input === 'string') { try { input = JSON.parse(input) } catch { return errorResult('Input must be a JSON object.') } }
  if (input === undefined || input === null) input = {}
  const parsed = tool.input.safeParse(input)
  if (!parsed.success) {
    const why = parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')
    return errorResult(`Invalid input for ${tool.name}: ${why}`)
  }
  try {
    return toResult(await tool.execute(parsed.data, ctx))
  } catch (e) {
    if (e instanceof ToolError) return errorResult(e.message)
    if ((e as Error)?.name === 'AbortError') return errorResult('Cancelled.')
    return errorResult((e as Error)?.message || 'Something went wrong.')
  }
}

// ----------------------------------------------------------------- browser backends
type Registration = { name: string; dispose: () => void }
type RegisterOptions = { signal?: AbortSignal }
type LegacyModelContext = {
  registerTool?: (tool: unknown, opts?: RegisterOptions) => unknown
  unregisterTool?: (name: string) => unknown
}
type ToolManager = { registerTool: (tool: unknown, opts?: RegisterOptions) => Promise<unknown> }

export type WebMcpBackend = 'document' | 'toolManager' | 'navigator' | null

function docMc(): LegacyModelContext | undefined {
  if (typeof document === 'undefined') return undefined
  const mc = (document as unknown as { modelContext?: LegacyModelContext }).modelContext
  return mc && typeof mc.registerTool === 'function' ? mc : undefined
}
function toolManager(): ToolManager | undefined {
  if (typeof window === 'undefined') return undefined
  const tm = (window as unknown as { toolManager?: ToolManager }).toolManager
  return tm && typeof tm.registerTool === 'function' ? tm : undefined
}
function navMc(): LegacyModelContext | undefined {
  if (typeof navigator === 'undefined' || !('modelContext' in navigator)) return undefined
  const mc = (navigator as unknown as { modelContext?: LegacyModelContext }).modelContext
  return mc && typeof mc.registerTool === 'function' ? mc : undefined
}

/** Which WebMCP surface this browser offers (null = none: the registry is a no-op). */
export function webMcpBackend(): WebMcpBackend {
  return docMc() ? 'document' : toolManager() ? 'toolManager' : navMc() ? 'navigator' : null
}
export function webMcpSupported() { return webMcpBackend() !== null }

const live = new Map<string, Registration>()
const quiet = (p: unknown) => { if (p && typeof (p as Promise<unknown>).then === 'function') (p as Promise<unknown>).then(undefined, (e: unknown) => console.warn('[webmcp]', (e as Error)?.message ?? e)) }

/**
 * Registers one tool with the browser. Returns an unregister function (always safe to call).
 * Registering a name that is already live replaces the older registration.
 */
export function registerTool(tool: AnyTool): () => void {
  const backend = webMcpBackend()
  if (!backend) return () => {}
  live.get(tool.name)?.dispose()

  const inputSchema = toInputSchema(tool.input)
  const annotations = { readOnlyHint: false, untrustedContentHint: false, consequentialHint: false, ...tool.annotations }
  // execute(input, second): second is { signal } (current Chrome / spec) or a ModelContextClient (early preview)
  const execute = (input: unknown, second?: unknown) => {
    const signal = second && typeof second === 'object' && (second as { signal?: unknown }).signal instanceof AbortSignal ? (second as { signal: AbortSignal }).signal : undefined
    return runTool(tool, input, { signal })
  }
  const ctl = new AbortController()
  let dispose: () => void

  try {
    if (backend === 'document') {
      const mc = docMc()!
      quiet(mc.registerTool!({ name: tool.name, title: tool.title, description: tool.description, inputSchema, annotations, execute }, { signal: ctl.signal }))
      dispose = () => { ctl.abort(); if (typeof mc.unregisterTool === 'function') { try { quiet(mc.unregisterTool(tool.name)) } catch { /* already gone */ } } }
    } else if (backend === 'toolManager') {
      const tm = toolManager()!
      quiet(tm.registerTool({
        name: tool.name,
        naturalLanguageProperties: { title: tool.title, description: tool.description, inputSchema, outputSchema: { type: 'object' }, annotations },
        execute,
      }, { signal: ctl.signal }))
      dispose = () => ctl.abort()
    } else {
      const mc = navMc()!
      const handle = mc.registerTool!({ name: tool.name, title: tool.title, description: tool.description, inputSchema, annotations, execute })
      quiet(handle)
      dispose = () => {
        try {
          if (handle && typeof (handle as { unregister?: () => void }).unregister === 'function') (handle as { unregister: () => void }).unregister()
          else quiet(mc.unregisterTool?.(tool.name))
        } catch { /* already gone */ }
      }
    }
  } catch (e) {
    console.warn('[webmcp] could not register', tool.name, (e as Error)?.message)
    return () => {}
  }

  const reg: Registration = { name: tool.name, dispose: () => { if (live.get(tool.name) === reg) live.delete(tool.name); dispose() } }
  live.set(tool.name, reg)
  return reg.dispose
}

export function registerTools(tools: AnyTool[]): () => void {
  const offs = tools.map(registerTool)
  return () => offs.forEach((off) => off())
}

/** names currently registered by this page (debugging / tests) */
export function registeredToolNames(): string[] { return [...live.keys()] }

/**
 * Registers `tools` while the calling component is mounted. The set re-registers only when the tool NAMES
 * change; `execute` always runs the latest closure, so passing a fresh array each render is fine.
 */
export function useWebMcpTools(tools: AnyTool[], enabled = true): void {
  const latest = useRef(tools)
  useEffect(() => { latest.current = tools })
  const key = enabled ? tools.map((t) => t.name).join('|') : ''
  useEffect(() => {
    if (!key || !webMcpSupported()) return
    const names = key.split('|')
    const defs = names.map((n) => latest.current.find((t) => t.name === n)).filter((t): t is AnyTool => !!t)
    return registerTools(defs.map((t) => ({
      ...t,
      execute: (input: unknown, ctx: ToolContext) => (latest.current.find((x) => x.name === t.name) ?? t).execute(input, ctx),
    })))
  }, [key])
}

// ----------------------------------------------------------------- small helpers for tool authors
/** Resolves when `test()` is truthy (checked on every store change via `subscribe`), or with null after `ms`. */
export function waitFor<T>(subscribe: (fn: () => void) => () => void, test: () => T | null | undefined | false, ms: number, signal?: AbortSignal): Promise<T | null> {
  return new Promise((resolve) => {
    const first = test()
    if (first) { resolve(first); return }
    let done = false
    const finish = (v: T | null) => { if (done) return; done = true; clearTimeout(timer); unsub(); signal?.removeEventListener('abort', onAbort); resolve(v) }
    const onAbort = () => finish(null)
    const unsub = subscribe(() => { const v = test(); if (v) finish(v) })
    const timer = setTimeout(() => finish(null), ms)
    signal?.addEventListener('abort', onAbort)
  })
}
