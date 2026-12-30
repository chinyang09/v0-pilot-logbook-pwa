/**
 * A time with a 12-hour clock's "AM" / "PM" set small after it — "09:16 PM"
 * at a figure's size did not fit half a narrow tile and was cut to "09:16 …",
 * and on the flight tile it crowded the block between the two times (Dec
 * 2026 audit). Any other text is drawn as it is.
 */
export function ClockText({ text }: { text: string }) {
  const m = /^(.*\d)\s?([AaPp]\.?[Mm]\.?)$/.exec(text)
  if (!m) return <>{text}</>
  return (
    <>
      {m[1]}
      <span className="ml-px text-[0.62em] font-semibold uppercase">{m[2].replace(/\./g, "")}</span>
    </>
  )
}
