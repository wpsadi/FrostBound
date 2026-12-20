// drei <Html> creates a React root on its container in a layout effect and unmounts it synchronously in
// the cleanup. Under React 19 that logs "Attempted to synchronously unmount a root while React was
// already rendering" whenever a label / emote / chat bubble disappears, and when Suspense hides and
// re-shows the tree the same container gets a second createRoot().
// Fix: give every effect run its own `display:contents` host element (layout-neutral) and unmount the
// old root one tick later, outside React's commit. Idempotent; runs on postinstall.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
let root
try { root = dirname(require.resolve('@react-three/drei/package.json')) } catch { process.exit(0) }
const MARK = '/* frostbound: html-root-v2 */'
const p = join(root, 'web/Html.js') // ESM build — the one Next/Turbopack bundles
if (!existsSync(p)) process.exit(0)
let s = readFileSync(p, 'utf8')
if (s.includes(MARK)) process.exit(0)

// undo the earlier v1 patch if present
s = s.replace('setTimeout(() => currentRoot.unmount(), 0); /* frostbound: deferred unmount */', 'currentRoot.unmount();')

const CREATE = 'const currentRoot = root.current = ReactDOM.createRoot(el);'
const UNMOUNT = 'currentRoot.unmount();'
if (!s.includes(CREATE) || !s.includes(UNMOUNT)) {
  console.warn('[patch-drei] Html.js layout changed — patch not applied')
  process.exit(0)
}
s = s.replace(CREATE, `const host = document.createElement('div'); host.style.display = 'contents'; el.appendChild(host); const currentRoot = root.current = ReactDOM.createRoot(host); ${MARK}`)
s = s.replace(UNMOUNT, `setTimeout(() => { currentRoot.unmount(); host.remove(); }, 0);`)
writeFileSync(p, s)
console.log('[patch-drei] patched web/Html.js')
