import type { Metadata, Viewport } from "next";
import { Cairo, Inter, Noto_Kufi_Arabic, Oswald } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { GrainOverlay } from "@/components/shared/grain-overlay";
import { LocaleProvider } from "@/lib/i18n/provider";
import { DEFAULT_LOCALE, LOCALE_STORAGE_KEY } from "@/lib/i18n/locales";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const oswald = Oswald({
  variable: "--font-oswald",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

/**
 * Arabic counterparts to Inter and Oswald.
 *
 * Oswald has no Arabic coverage at all, so an Arabic heading in `.font-display`
 * would silently fall through to whatever the phone happens to have. Noto Kufi
 * stands in for it: geometric, flat-sided, and the closest thing in Arabic to
 * the wanted-poster weight the display face is there for. Cairo carries body
 * text — it pairs with Inter without a visible seam at the sizes this app uses.
 * docs/ART_DIRECTION.md §1.
 */
const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic", "latin"],
  display: "swap",
});

const notoKufi = Noto_Kufi_Arabic({
  variable: "--font-kufi",
  subsets: ["arabic"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  // Static metadata cannot follow the in-app locale without making every route
  // dynamic, so the tab and install name stay bilingual rather than picking a
  // side. This is chrome, not game copy.
  title: "Mafia · مافيا",
  applicationName: "Mafia",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Mafia",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  // The whole app fits one screen per phase. Letting the user pinch-zoom or
  // double-tap-zoom only ever breaks the layout mid-game.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

/**
 * Sets `lang` and `dir` from localStorage before the first paint.
 *
 * Without it an Arabic player gets one frame of left-to-right layout in a Latin
 * face while React hydrates. The strings themselves still arrive with hydration
 * — see the note in src/lib/i18n/provider.tsx — but direction and typeface are
 * the parts that read as a visible jolt, and both are plain document
 * attributes, so a few lines can set them early.
 *
 * Interpolated from the real constants so the script and the provider cannot
 * drift apart on the storage key.
 */
const localeScript = `
try {
  var l = localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)});
  if (l !== "en" && l !== "ar") l = ${JSON.stringify(DEFAULT_LOCALE)};
  document.documentElement.lang = l;
  document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
} catch (e) {}
`.trim();

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang={DEFAULT_LOCALE}
      dir="ltr"
      // The script below rewrites lang/dir before React hydrates, which is a
      // mismatch by construction — the same arrangement next-themes uses for
      // the theme class.
      suppressHydrationWarning
      className={`dark ${inter.variable} ${oswald.variable} ${cairo.variable} ${notoKufi.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: localeScript }} />
      </head>
      <body className="bg-ink-950 flex min-h-full flex-col">
        <LocaleProvider>
          <GrainOverlay />
          {children}
          <Toaster position="top-center" />
        </LocaleProvider>
      </body>
    </html>
  );
}
