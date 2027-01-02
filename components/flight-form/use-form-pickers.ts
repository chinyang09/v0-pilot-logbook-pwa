/** The pages a flight's airports, aeroplane and crew are picked on: saved and kept in place first. */
import { useRouter } from "next/navigation";
import { setNextPageTransition } from "@/lib/layout/page-transition";
import type { FlightLog } from "@/lib/db";
import { pickingFor } from "@/components/flight-form/reading";

export function useFormPickers(
  formData: Partial<FlightLog>,
  saveScrollPosition: () => void,
  forceSave: () => Promise<string | null>,
) {
  const router = useRouter();
  // Navigate to picker pages for aircraft/airport/crew selection.
  // Both mobile and desktop navigate to the same pages. On desktop, the page
  // shows in the main panel while FlightForm stays in the detail panel.
  // Pickers write directly to Dexie — no URL data params needed.

  const openAirportPicker = async (field: "departureIcao" | "arrivalIcao") => {
    if (!formData.id) return;
    saveScrollPosition();
    await forceSave();
    pickingFor(formData.id);
    const params = new URLSearchParams();
    params.set("field", field);
    params.set("flightId", formData.id);
    setNextPageTransition("push");
    router.push(`/airports?${params.toString()}`);
  };

  const openAircraftPicker = async () => {
    if (!formData.id) return;
    saveScrollPosition();
    await forceSave();
    pickingFor(formData.id);
    const params = new URLSearchParams();
    params.set("select", "true");
    params.set("field", "aircraftReg");
    params.set("flightId", formData.id);
    setNextPageTransition("push");
    router.push(`/aircraft?${params.toString()}`);
  };

  const openCrewPicker = async (field: string) => {
    if (!formData.id) return;
    saveScrollPosition();
    await forceSave();
    pickingFor(formData.id);
    const params = new URLSearchParams();
    params.set("field", field);
    params.set("flightId", formData.id);
    setNextPageTransition("push");
    router.push(`/crew?${params.toString()}`);
  };

  return { openAirportPicker, openAircraftPicker, openCrewPicker };
}
