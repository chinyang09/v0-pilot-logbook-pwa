'use client'

import * as React from 'react'
import * as SwitchPrimitive from '@radix-ui/react-switch'

import { cn } from '@/lib/utils'
import { haptic } from '@/lib/utils/haptics'

function Switch({
  className,
  onCheckedChange,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      // A switch is a `tap` in the haptics table (design audit, Dec 2026).
      onCheckedChange={(checked) => {
        haptic('tap')
        onCheckedChange?.(checked)
      }}
      className={cn(
        // 28×48 — between iOS's 31×51 and Material 3's 32×52, and no longer
        // a web-sized 24×40 beside the native-sized wheels and menus (design
        // audit, Dec 2026). A track you can see OFF as well as on: the off
        // track was `--input` at 80%, which on a dark card is ΔL ≈ 0.01 —
        // only the knob showed, a white dot floating at the row's end. It is
        // a tint of the foreground now (iOS's systemFill does the same), so
        // it reads on any palette and either mode. The ROW is the hit area
        // (`ToggleRow`).
        'group peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-foreground/15 dark:data-[state=unchecked]:bg-foreground/25 focus-visible:border-ring focus-visible:ring-ring/50 inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-transparent transition-colors outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={
          // The knob stretches toward the travel while pressed, as iOS's does
          // — a scale on a transform, from the side it rests on.
          'bg-background dark:data-[state=unchecked]:bg-foreground dark:data-[state=checked]:bg-primary-foreground pointer-events-none ml-px block size-6 rounded-full shadow-sm ring-0 transition-transform duration-[var(--tap-ms)] ease-[var(--tap-ease)] data-[state=checked]:translate-x-[calc(100%-4px)] data-[state=unchecked]:translate-x-0 data-[state=unchecked]:origin-left data-[state=checked]:origin-right group-active:scale-x-[1.18] group-disabled:scale-x-100'
        }
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
