import { DecryptionError } from "./crypto";
import { apiError, isStorageFullError } from "./response";

/** The answer to a request whose handler threw. */
export function failureResponse(error: unknown): Response {
  console.error("Unhandled request error", error);
  if (error instanceof DecryptionError) {
    return apiError(503, "DECRYPTION_FAILED", "Encrypted memo content is unavailable. Check the server encryption key before retrying.");
  }
  // A full database is the one write failure the owner can act on, so it
  // gets its own code instead of the generic 500.
  if (isStorageFullError(error)) {
    return apiError(507, "STORAGE_FULL", "The D1 database is full. Free space by emptying Trash or permanently deleting memos with images.");
  }
  return apiError(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
}
