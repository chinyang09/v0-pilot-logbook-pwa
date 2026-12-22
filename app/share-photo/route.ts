/**
 * Where a photo SHARED into the installed app is posted (the manifest's
 * `share_target`). The service worker answers it (`receiveSharedPhoto`,
 * sw.js) and keeps the photo for the logbook; this route is reached only when
 * no worker controls the app yet (the first launch after install), and opens
 * the logbook rather than an error page.
 */

import { NextResponse } from "next/server"

const toLogbook = (request: Request) => NextResponse.redirect(new URL("/logbook", request.url), 303)

export const POST = toLogbook
export const GET = toLogbook
