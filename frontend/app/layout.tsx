import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { Baloo_2, Fredoka, Noto_Color_Emoji, Noto_Sans_Devanagari, Noto_Sans_Symbols_2, Nunito } from "next/font/google"
import "./globals.css"
import { LazyAudioToggle } from "@/components/app/LazyAudioToggle"
import { fetchInvite } from "@/app/_invite/invite"
import { I18nProvider } from "@/lib/i18n/client"
import { dictFor, getLang } from "@/lib/i18n/server"
import { htmlLang } from "@/lib/i18n/lang"
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site"

// Storybook display face: Fredoka, a friendly rounded hand-cut face (CSS variable keeps its historical name --font-fell, which world2d/map.ts reads).
// Text faces use size-adjusted local fallbacks (adjustFontFallback) + "optional": if the webfont isn't there
// within the first ~100 ms the fallback stays for this page view, so text never re-flows mid-screen.
const display = Fredoka({ subsets: ["latin"], variable: "--font-fell", weight: ["500", "600", "700"], display: "optional", adjustFontFallback: true })
const sans = Nunito({ subsets: ["latin"], variable: "--font-nunito", weight: ["400", "600", "700", "800"], display: "optional", adjustFontFallback: true })
// Self-hosted colour emoji so icons never render as tofu boxes on machines without an emoji font.
// Google splits it by unicode-range, so browsers only fetch the slices actually on screen.
const emoji = Noto_Color_Emoji({ weight: "400", subsets: ["emoji"], variable: "--font-emoji", preload: false, display: "swap" })
// Monochrome dingbats the UI uses as ornaments (✦ ✧ ★ ♪ ✓ ✕ ❦ ☾ → …) aren't emoji, and Nunito/Fell don't carry them;
// without this, machines lacking DejaVu / Segoe UI Symbol show tofu. Also split by unicode-range → fetched on demand.
const symbols = Noto_Sans_Symbols_2({ weight: "400", subsets: ["symbols", "math"], variable: "--font-symbols", preload: false, display: "swap" })

// Hindi (Devanagari), i18n: only joined into the font stacks for html[lang="hi"] (globals.css) and `.font-deva`, and split by
// unicode-range, so English/Hinglish visitors never download them. display:block = a brief blank, never tofu boxes.
const deva = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-deva", weight: ["400", "600", "700", "800"], preload: false, display: "block" })
const devaDisplay = Baloo_2({ subsets: ["devanagari"], variable: "--font-deva-display", weight: ["500", "700"], preload: false, display: "block" })

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: { type: "website", siteName: SITE_NAME, title: SITE_TITLE, description: SITE_DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  // iOS ignores the web manifest's display mode; this makes "Add to Home Screen" launch chrome-less too
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "black-translucent" },
}

// viewport-fit=cover lets the game draw under the notch in landscape; the HUD pads itself with env(safe-area-inset-*)
export const viewport: Viewport = { themeColor: "#2b1d3a", width: "device-width", initialScale: 1, viewportFit: "cover" }

// Comfort prefs (set in the music-box card) applied before first paint; the card itself loads lazily.
const COMFORT_BOOT = `try{var d=document.documentElement,s=localStorage;if(s.getItem("fb.comfort.motion")==="1")d.dataset.motion="reduce";if(s.getItem("fb.comfort.text")==="1")d.dataset.text="lg";if(s.getItem("fb.comfort.contrast")==="1")d.dataset.contrast="high"}catch(e){}`

/**
 * Auth before first paint. proxy.ts already routes on the cookies; this covers the one case it can't see:
 * a token in localStorage whose marker cookie is gone. On "/", such a (non-expired) token re-arms the
 * ff_session cookie and replaces the page with the lobby (or the shared room in ?next) while <body> is
 * still hidden, so the login form never paints. "/?signout=1" (a stale token found server-side) drops it.
 * A sessionStorage guard makes the hop one-shot, so a token the backend rejects can never loop.
 */
const AUTH_BOOT = `try{var L=location,S=localStorage,q=new URLSearchParams(L.search),t=S.getItem("ff_token");if(L.pathname==="/"){if(q.get("signout")==="1")S.removeItem("ff_token");else if(t&&!/(^|; )ff_session=1/.test(document.cookie)&&!sessionStorage.getItem("fb.authboot")){var p=JSON.parse(atob(t.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));if(p.exp&&p.exp*1e3<Date.now())S.removeItem("ff_token");else{document.cookie="ff_session=1; path=/; max-age=1209600; samesite=lax";if(/(^|; )ff_session=1/.test(document.cookie)){sessionStorage.setItem("fb.authboot","1");document.documentElement.dataset.authRedirect="1";var n=q.get("next");L.replace(n&&/^\\/(room\\/[A-Za-z0-9]{5}$|lobby)/.test(n)?n:"/lobby")}}}}else sessionStorage.removeItem("fb.authboot")}catch(e){}`

/** The tale's mood is known server-side for /room/CODE (proxy.ts passes the code), so spooky rooms never paint cosy first. */
async function initialTheme(): Promise<"cosy" | "spooky"> {
  const code = (await headers()).get("x-fb-room")
  if (!code) return "cosy"
  const inv = await fetchInvite(code)
  return inv?.theme === "dark" ? "spooky" : "cosy"
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const theme = await initialTheme()
  const lang = await getLang() // i18n: ff_lang cookie → <html lang>, font stack and dictionary on the very first paint
  return (
    <html lang={htmlLang(lang)} data-lang={lang} data-theme={theme} suppressHydrationWarning className={`${display.variable} ${sans.variable} ${emoji.variable} ${symbols.variable} ${deva.variable} ${devaDisplay.variable} antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: COMFORT_BOOT + AUTH_BOOT }} />
      </head>
      <body className="min-h-svh bg-[#241833] font-sans text-white">
        <I18nProvider lang={lang} dict={dictFor(lang)}>
          {children}
          <LazyAudioToggle />
        </I18nProvider>
      </body>
    </html>
  )
}
