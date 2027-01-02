/** "+1" after a time on the day after the one its flight is shown under, on the same clock. */
export function NextDay() {
  return (
    <span className="ml-0.5 self-start align-super text-[10px] font-semibold leading-none">
      <span aria-hidden>+1</span>
      <span className="sr-only">, next day</span>
    </span>
  )
}
