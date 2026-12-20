import { Fragment, type ReactNode } from 'react'
import type { DictKey, TFn, Vars } from './dict'

/**
 * t() with React nodes in some placeholders (bold names, keycaps, live countdowns), so the sentence stays ONE key
 * and translators can reorder it: `richT(t, 'k', { names: <b>{x}</b> }, { n: 3 })`. See also `rich()` in client.tsx.
 */
export function richT(t: TFn, key: DictKey, nodes: Record<string, ReactNode>, vars?: Vars): ReactNode {
  const ids = Object.keys(nodes)
  const s = t(key, { ...vars, ...Object.fromEntries(ids.map((id, i) => [id, `\u0001${i}\u0001`])) })
  return s.split('\u0001').map((p, i) => (i % 2 ? <Fragment key={i}>{nodes[ids[Number(p)]!]}</Fragment> : p))
}
