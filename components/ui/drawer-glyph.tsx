/** The drawer's two lines, the lower one short (the Claude app's, 30 Dec 2026). */
export function DrawerGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden>
      <path d="M3.5 8.5h17M3.5 15.5h10.5" />
    </svg>
  )
}
