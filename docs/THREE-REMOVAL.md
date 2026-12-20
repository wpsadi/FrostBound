# three.js removal audit (front-end)

## Result
No route statically reaches three / @react-three/* / postprocessing (static-import closure from every app/**/page|layout checked).
Mini-game engines load via `next/dynamic` in `components/games/lazy.ts` (ssr:false), so the game route's initial bundle has no three.
`components/three/WebGLGuard.tsx`, `components/three/world/layout.ts` do NOT import three (pure TS; used by world2d/HUD).

## Direct importers of three-family packages (26 files, all dynamic-only)
- components/games/action/{CatchGame,DigGame,RhythmGame,RouteGame,MatchGame,MazeGame,SequenceGame,HiddenGame,common}.tsx
- components/games/puzzles/{SketchGame,FibGame,CipherGame,SortGame,CountGame,PitchGame,RiddleGame,MixGame,QuizGame}.tsx
- components/games/ui/{PuzzleLabel,PuzzleStage}.tsx
- components/three/assets/items.tsx, items/{bits,mystic,festive,kit,curios}.tsx
(`components/games/paper/*` are the three-free DOM replacements.)

## Steps to drop the deps later
1. Replace/retire the 3D engines: point `LAZY_ENGINES` in components/games/lazy.ts at the `games/paper/*` engines (PAPER_ENGINES) and delete the 26 files above (keep components/three/world/layout.ts and WebGLGuard.tsx, or move them to lib/ and fix ~20 imports in components/world2d, components/game).
   Remove `ItemModel` usage in game engines (only importers of components/three/assets).
2. In `next.config.ts` drop `optimizePackageImports: ["@react-three/drei", "three"]`.
3. `npm uninstall three @react-three/fiber @react-three/drei @react-three/postprocessing postprocessing @types/three` (also `bun remove ...` if bun.lock is kept in sync; both package-lock.json and bun.lock exist).
4. Verify: `grep -rE "from ['\"](three|@react-three|postprocessing)" app components lib hooks` is empty, then one `next build` (not before).
Expected savings: node_modules (three + drei + deps), several MB of lazy chunks.
