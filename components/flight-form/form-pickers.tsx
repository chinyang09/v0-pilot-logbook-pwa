"use client";

/** What opens over the form: signing, the time wheels, the date. */
import { HOME_CLOCK } from "@/lib/utils/home-clock";
import { dateOn } from "@/lib/utils/shown-time";
import { TimePicker } from "@/components/time-picker";
import { startOf } from "@/lib/utils/time-entry";
import { DatePicker } from "@/components/date-picker";
import type { FlightLog } from "@/lib/db";
import { SignatureDialog } from "@/components/signature-dialog";
import { isBlockFollowingField } from "@/lib/utils/flight-calculations";
import { getCurrentTimeUTC } from "@/lib/utils/time";
import type { OooiField } from "@/lib/utils/oooi-sequence";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function FormPickers({ form }: { form: FlightFormModel }) {
  const {
    formData,
    updateField,
    zulu,
    shownDate,
    canStampNow,
    handleTimeSelect,
    trackedFields,
    pickerNext,
    pickerLabel,
    rosteredReport,
    signatureOpen,
    setSignatureOpen,
    flightCrew,
    handleSignatureSave,
    handleLicenseUpdate,
    activeTimePicker,
    setActiveTimePicker,
    timePickerFrame,
    setTimePickerFrame,
    datePickerOpen,
    setDatePickerOpen,
  } = form;
  return (
    <>
    <SignatureDialog
      open={signatureOpen}
      onClose={() => setSignatureOpen(false)}
      onSave={handleSignatureSave}
      onLicenseUpdate={handleLicenseUpdate}
      initialSignature={formData.signature}
      flightCrew={flightCrew}
    />

    {/* Time Picker Modal */}
    {activeTimePicker && (
      <TimePicker
        step={activeTimePicker}
        isOpen={!!activeTimePicker}
        initialTime={(formData[activeTimePicker as keyof FlightLog] as string) || ""}
        // A blank row starts near its answer: a time tracking holds, else
        // beside the times already in, else this minute on the day itself.
        startAt={
          trackedFields.get(activeTimePicker as OooiField)?.value ||
          (activeTimePicker === "reportTime" ? rosteredReport : startOf(formData, activeTimePicker)) ||
          (canStampNow && !isBlockFollowingField(activeTimePicker) ? getCurrentTimeUTC() : "")
        }
        onSelect={handleTimeSelect}
        next={pickerNext ? { label: pickerLabel(pickerNext), onNext: (time) => handleTimeSelect(time, pickerNext) } : undefined}
        onClose={() => setActiveTimePicker(null)}
        label={pickerLabel(activeTimePicker)}
        duration={isBlockFollowingField(activeTimePicker)}
        frame={timePickerFrame}
        onFrameChange={setTimePickerFrame}
      />
    )}

    {datePickerOpen && (
      <DatePicker
        isOpen={datePickerOpen}
        initialDate={shownDate}
        onSelect={(value) => {
          updateField("date", dateOn(value, formData.outTime || formData.scheduledOut, zulu));
        }}
        onClose={() => setDatePickerOpen(false)}
        label={`Date (${zulu ? "UTC" : HOME_CLOCK})`}
        utc={zulu}
      />
    )}
    </>
  );
}
