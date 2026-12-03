import type { FirmwareRow } from "../../server/src/types";

// A provisioned (or pre-2.3.0) image embeds its board's token: only that board can install it.
// A generic image has no token: any board that keeps its own in NVS (stored_credentials in
// its last status) can install it. The server checks both again on the "ota" command.
export function firmwareFor(list: FirmwareRow[], deviceId: string, storedCredentials: boolean): FirmwareRow[] {
  return list.filter((f) => (f.generic ? storedCredentials : f.device_id === deviceId));
}
