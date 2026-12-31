"use client"

/** Experience is part of the Summary (31 Dec 2026). Kept so an old link or an installed app's last page still lands there. */

import { useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { PageLoading } from "@/components/ui/page-loading"

export default function ExperienceRedirect() {
  const router = useRouter()
  const selected = useSearchParams().get("selected")

  useEffect(() => {
    router.replace(selected ? `/summary?selected=${encodeURIComponent(selected)}` : "/summary", { scroll: false })
  }, [router, selected])

  return <PageLoading />
}
