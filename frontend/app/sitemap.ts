import type { MetadataRoute } from "next"
import { BUILD_TIME, SITE_URL } from "@/lib/site"

// Public, indexable pages only. /companion is noindex (pairing window) and /lobby, /room/* are private.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/`, lastModified: BUILD_TIME, changeFrequency: "weekly", priority: 1 }]
}
