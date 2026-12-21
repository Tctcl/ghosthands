import type { MdnsService, MdnsServicesResult } from "../../shared/connect.js";
import type { AdbRunner } from "../adb.js";

/**
 * Parses `adb mdns services`. Real output has a header line and tab-separated
 * columns: instance name, service type and host:port.
 */
export function parseMdnsServices(output: string): MdnsService[] {
  const services: MdnsService[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("*") || /^list of/i.test(line)) continue;
    let columns = line
      .split(/\t+|\s{2,}/)
      .map((column) => column.trim())
      .filter((column) => column !== "");
    if (columns.length < 3) {
      columns = line.split(/\s+/).filter((column) => column !== "");
    }
    if (columns.length < 3) continue;
    const name = columns[0];
    const rawType = columns[1];
    const addressText = columns[2];
    if (name === undefined || rawType === undefined || addressText === undefined) continue;
    const type = rawType.replace(/\.$/, "");
    if (!type.startsWith("_") || !/\._(?:tcp|udp)$/.test(type)) continue;
    const separator = addressText.lastIndexOf(":");
    if (separator <= 0 || separator === addressText.length - 1) continue;
    const host = addressText.slice(0, separator).replace(/^\[|\]$/g, "");
    const portText = addressText.slice(separator + 1);
    if (!/^\d{1,5}$/.test(portText) || host === "") continue;
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
    services.push({ name, type, host, port, address: `${host}:${port}` });
  }
  return services;
}

/** Finds a service by type and optionally by its instance name. */
export function findMdnsService(
  services: readonly MdnsService[],
  type: string,
  name?: string,
): MdnsService | undefined {
  const wantedType = type.replace(/\.$/, "");
  return services.find(
    (service) => service.type === wantedType && (name === undefined || service.name === name),
  );
}

/** Finds the connect service that belongs to a paired device, preferring the same instance name. */
export function findConnectService(
  services: readonly MdnsService[],
  name: string,
  host: string,
): MdnsService | undefined {
  return (
    findMdnsService(services, "_adb-tls-connect._tcp", name) ??
    services.find((service) => service.type === "_adb-tls-connect._tcp" && service.host === host)
  );
}

/** Runs `adb mdns services` and parses the result. */
export async function listMdnsServices(runAdb: AdbRunner): Promise<MdnsServicesResult> {
  try {
    const output = (await runAdb(["mdns", "services"], { timeoutMs: 5000 })).toString("utf8");
    return { ok: true, services: parseMdnsServices(output), raw: output };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), raw: "" };
  }
}
