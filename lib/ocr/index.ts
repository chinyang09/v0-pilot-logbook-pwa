/**
 * OCR Module
 */

export {
  extractTextFromImage,
  checkOCRModelsCached,
  ensureOCRModelsCached,
  warmOCR,
} from "./ocr-service"

export {
  extractFlightData,
  validateExtractedData,
  unsureTimes,
  timesRead,
  locateReadTimes,
  type ReadRegion,
  type OooiReadField,
  type OcrResult,
  type ExtractedFlightData,
} from "./oooi-extractor"
