import type { Metadata, Viewport } from "next"

// What a message app shows for the link. It says nothing of whose it is: the
// secret after the `#` never reaches us from a preview.
const title = "Check & Sign Flights"
const description = "A pilot has asked you to check flights in their logbook and sign them."

export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  openGraph: { title, description, siteName: "OOOI", type: "website" },
}

/** A page somebody was sent, to read figures on: it zooms (`NativeFeel` stands down as well). */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
}

export default function SignLayout({ children }: { children: React.ReactNode }) {
  return children
}
