export interface ParsedAddress {
  readonly host: string;
  readonly port: number;
}

export type AddressParseResult =
  | { readonly ok: true; readonly value: ParsedAddress }
  | { readonly ok: false; readonly error: string };

/** Parses an IP:port or host:port address, such as 192.168.1.42:37001. */
export function parseIpPort(value: string): AddressParseResult {
  const trimmed = value.trim();
  const separator = trimmed.lastIndexOf(":");
  if (separator <= 0 || separator === trimmed.length - 1) {
    return { ok: false, error: "Enter the phone's address as IP:port, such as 192.168.1.42:37001." };
  }
  const host = trimmed.slice(0, separator).trim();
  const portText = trimmed.slice(separator + 1).trim();
  if (host === "" || /[\s/\\]/.test(host)) {
    return { ok: false, error: "Enter the phone's IP address, such as 192.168.1.42." };
  }
  if (!/^\d{1,5}$/.test(portText)) {
    return { ok: false, error: "Enter the port as a number from 1 to 65535." };
  }
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: "Enter the port as a number from 1 to 65535." };
  }
  return { ok: true, value: { host, port } };
}

export interface PairFormValues {
  readonly host: string;
  readonly pairingPort: number;
  readonly code: string;
  readonly connectPort: number;
}

/** Validates the four values adb pair and adb connect need. Returns the first problem, or undefined. */
export function pairFormError(values: PairFormValues): string | undefined {
  if (values.host.trim() === "") return "Enter the phone's IP address.";
  if (!/^\d{6}$/.test(values.code.trim())) {
    return "Enter the 6-digit pairing code from Wireless debugging.";
  }
  if (!Number.isInteger(values.pairingPort) || values.pairingPort < 1 || values.pairingPort > 65535) {
    return "Enter the pairing port, a number from 1 to 65535.";
  }
  if (!Number.isInteger(values.connectPort) || values.connectPort < 1 || values.connectPort > 65535) {
    return "Enter the connect port, a number from 1 to 65535.";
  }
  return undefined;
}
