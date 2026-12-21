const NAME_HEX = "0123456789abcdef";
const PASSWORD_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Generates a random QR service name and password that avoid QR delimiters. */
export function generateQrCredentials(
  fill: (bytes: Uint8Array) => Uint8Array = (bytes) => {
    const out = new Uint8Array(bytes.length);
    globalThis.crypto.getRandomValues(out);
    return out;
  },
): { readonly name: string; readonly password: string } {
  const nameBytes = fill(new Uint8Array(8));
  let suffix = "";
  for (const byte of nameBytes) suffix += NAME_HEX[byte % NAME_HEX.length] ?? "0";
  const passwordBytes = fill(new Uint8Array(12));
  let password = "";
  for (const byte of passwordBytes) password += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length] ?? "a";
  return { name: `gh-${suffix}`, password };
}
