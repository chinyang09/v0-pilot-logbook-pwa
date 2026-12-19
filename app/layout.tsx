import type React from "react"
import type { Metadata, Viewport } from "next"
import { ServiceWorkerRegister } from "@/components/service-worker-register"
import { NativeFeel } from "@/components/native-feel"
import { SyncProvider } from "@/components/providers/sync-provider"
import { AuthProvider } from "@/components/providers/auth-provider"
import { ThemeProvider } from "@/components/providers/theme-provider"

import { OCRModelsPreloader } from "@/components/ocr-models-preloader"
import { AppAlertHost } from "@/components/ui/app-alert-host"
import { PALETTE_BOOT_SCRIPT } from "@/lib/theme/apply"
import { STARTUP_IMAGES } from "@/lib/pwa/startup-images"
import "./globals.css"

export const metadata: Metadata = {
  title: "OOOI",
  description: "Professional pilot logbook with offline capability and cloud sync",
  other: {
    "mobile-web-app-capable": "yes",
    "application-name": "OOOI",
  },
  appleWebApp: {
    capable: true,
    // A SOLID status bar (the owner, Dec 2026): iOS 26–27 draws its own
    // progressive blur over an installed app's content under a translucent
    // status bar, and in iOS 27 it misdraws it. With "black" iOS paints the
    // bar itself and the app starts under it (the safe-area top is then 0,
    // and `--top-inset` follows). Revisit "black-translucent" — content
    // under the bar, our own band behind it — once iOS fixes the blur.
    // iOS reads this when the app is added to the Home Screen.
    statusBarStyle: "black",
    title: "OOOI",
    // The app's empty frame per device, so iOS shows it between the tap on
    // the icon and the first paint instead of a white screen
    // (scripts/generate-startup-images.mjs).
    startupImage: STARTUP_IMAGES,
  },
  icons: {
    icon: "/icon-192.png",
    apple: "/icon-192.png",
  },
}

export const viewport: Viewport = {
  // No `themeColor` here on purpose. The status bar's colour is the ground of
  // the mode ON SCREEN, which only the page knows (the app's own light/dark,
  // not the OS's), and a tag Next renders is put back to these static values
  // on every client navigation. PALETTE_BOOT_SCRIPT creates and owns the tag.
  // No `colorScheme` either: Next puts its `<meta name="color-scheme">` back
  // on client navigations, and Chrome takes a re-inserted color-scheme meta as
  // a PLATFORM COLOUR change — a style recalculation of the whole document
  // (~2,000 elements, 77–180ms at a 4× throttle on every return to the Flight
  // Deck). next-themes sets `color-scheme` on <html> itself before the first
  // paint, and globals.css carries the fallback.
  width: "device-width",
  initialScale: 1,
  // No page zoom — the owner's call (Nov 2026): the PWA should behave like a
  // native app, and a native app does not pinch-zoom its whole screen. Chrome
  // honours these; WebKit ignores them, so `NativeFeel` cancels its pinch
  // gesture. Text fields stay 16px or more on a phone so iOS never zooms on
  // focus either. The FDP timeline keeps its OWN pinch (pointer events).
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The chosen palette, back on screen before the first paint — from
            localStorage, so it needs no network (see lib/theme/apply.ts). */}
        <script dangerouslySetInnerHTML={{ __html: PALETTE_BOOT_SCRIPT }} />
        {/* The manifest carries the navigation bar's colour per device, read
            from a cookie (lib/pwa/manifest.ts) — and a manifest is fetched
            WITHOUT cookies unless its link says use-credentials. */}
        <link rel="manifest" href="/manifest.json" crossOrigin="use-credentials" />
        {/* Windows tile colour: the header band, as theme-color. */}
        <meta name="msapplication-TileColor" content="#090a0d" />
        {/* Inter is the single app typeface (sans + numbers). */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* crossOrigin: fetched in CORS mode the response is readable, so the
            service worker can cache it (an opaque no-cors response is never
            stored) and the app keeps Inter offline. */}
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap"
          rel="stylesheet"
          crossOrigin="anonymous"
        />
      </head>
      <body className="bg-background font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          <ServiceWorkerRegister />
          <NativeFeel />
          <OCRModelsPreloader />
          <AuthProvider>
            <SyncProvider>{children}</SyncProvider>
          </AuthProvider>
          {/* The app's own confirm/alert — asked from anywhere, login included. */}
          <AppAlertHost />
        </ThemeProvider>
      </body>
    </html>
  )
}
