// The one definition of a passcode the app will set: first-run setup, the
// upgrade to end-to-end encryption, a reset with the recovery code and
// Change passcode. Signing in checks no format at all, so a passcode set
// under an older rule keeps working.
//
// The passcode is what the notebook's encryption hangs on: someone holding a
// copy of the database can try passcodes against it for as long as they
// like, slowed only by Argon2id. Ten characters that are not all digits put
// that out of reach; a PIN would not.
//
// Letters (case-sensitive), digits and the printable ASCII symbols; no
// spaces, and nothing outside ASCII. A full-width digit or a letter typed
// through an input method can look the same as its ASCII twin and still hash
// differently, so a passcode set on one keyboard could fail on another.
// 64 leaves room for a password manager's generated passwords.

export const PASSCODE_MIN = 10;
export const PASSCODE_MAX = 64;

export type PasscodeIssue = "PASSCODE_SPACE" | "PASSCODE_CHARACTER" | "PASSCODE_TOO_SHORT" | "PASSCODE_TOO_LONG" | "PASSCODE_ALL_DIGITS";

/** Why this passcode cannot be set, or null. */
export function passcodeIssue(value: string): PasscodeIssue | null {
  if (/\s/.test(value)) return "PASSCODE_SPACE";
  if (/[^\x21-\x7e]/.test(value)) return "PASSCODE_CHARACTER";
  if (value.length < PASSCODE_MIN) return "PASSCODE_TOO_SHORT";
  if (value.length > PASSCODE_MAX) return "PASSCODE_TOO_LONG";
  if (/^\d+$/.test(value)) return "PASSCODE_ALL_DIGITS";
  return null;
}
