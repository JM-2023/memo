import { webcrypto } from "node:crypto";
import { argv, exit } from "node:process";

const password = argv[2];
if (!password) {
  console.error('Usage: npm run hash-password -- "<passcode>"');
  exit(1);
}

// Keep in sync with passcodeIssue in src/lib/passcodeRules.ts: a hash of a
// passcode the app would refuse to set could still sign in, but the login
// field (64 characters at most) might not be able to type it.
if (/\s/.test(password) || /[^\x21-\x7e]/.test(password) || password.length < 4 || password.length > 64) {
  console.error("A passcode is 4-64 letters, digits or symbols (ASCII), with no spaces.");
  exit(1);
}

function base64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

// Keep in sync with HASH_ITERATIONS in functions/api/_utils/auth.ts: the
// deployed Workers runtime rejects PBKDF2 above 100k iterations.
const iterations = 100000;
const salt = webcrypto.getRandomValues(new Uint8Array(16));
const key = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
const derived = await webcrypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);

console.log(`pbkdf2_sha256$${iterations}$${base64Url(salt)}$${base64Url(new Uint8Array(derived))}`);
