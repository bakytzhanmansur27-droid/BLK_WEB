import { setMaintenance } from "./helpers";

/**
 * После прогона: режим обслуживания staging выключен, даже если сценарий
 * техработ упал посередине.
 */
export default async function globalTeardown() {
  await setMaintenance(false);
}
