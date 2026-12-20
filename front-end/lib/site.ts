/** The ONE place the public site origin lives (sitemap, robots, metadataBase, canonical). Set env SITE_URL to the public frontend origin in production (dev default: http://localhost:3000). */
export const SITE_URL = (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, "")
export const SITE_NAME = "Frostbound"
export const SITE_TITLE = "Frostbound — a cosy collaborative Christmas adventure"
export const SITE_DESCRIPTION = "Gather your friends in a cosy 2D snowy village for a five-day Christmas mystery, with AI characters, puzzles and mischief."
/** Evaluated once per build/server start: the sitemap's lastModified. */
export const BUILD_TIME = new Date()
