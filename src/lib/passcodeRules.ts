// The one definition of a passcode the app will store, shared by first-run
// setup, Change passcode (client and server) and scripts/hash-password.mjs,
// which keeps an inlined copy. Signing in checks no format at all: it only
// compares hashes, so a passcode stored under an older rule (4–18 digits)
// keeps working.
//
// Letters (case-sensitive), digits and the printable ASCII symbols; no
// spaces, and nothing outside ASCII. A full-width digit or a letter typed
// through an input method can look the same as its ASCII twin and still hash
// differently, so a passcode set on one keyboard could fail on another.
// 64 leaves room for a password manager's generated passwords (Apple's run to
// 20 characters with hyphens).

export const PASSCODE_MIN = 4;
export const PASSCODE_MAX = 64;

export type PasscodeIssue = "PASSCODE_SPACE" | "PASSCODE_CHARACTER" | "PASSCODE_TOO_SHORT" | "PASSCODE_TOO_LONG";

/** Why this passcode cannot be set, or null. */
export function passcodeIssue(value: string): PasscodeIssue | null {
  if (/\s/.test(value)) return "PASSCODE_SPACE";
  if (/[^\x21-\x7e]/.test(value)) return "PASSCODE_CHARACTER";
  if (value.length < PASSCODE_MIN) return "PASSCODE_TOO_SHORT";
  if (value.length > PASSCODE_MAX) return "PASSCODE_TOO_LONG";
  return null;
}
