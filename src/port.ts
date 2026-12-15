// Checks the gateway port the user chooses, and finds a free one when it is taken.
// Imports nothing from Electron, so the smoke check can run it.
import { createServer } from "node:net";

export const PORT_RANGE_MESSAGE = "Choose a port from 1024 to 65535.";
/** How many ports after a taken one are tried before giving up. */
const FREE_PORT_TRIES = 20;

/** A whole number from 1024 to 65535, given as a number or as digits. Lower ports need administrator rights on macOS and Linux. */
export function parseGatewayPort(value: unknown): number {
  const port = typeof value === "number" ? value : typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(PORT_RANGE_MESSAGE);
  return port;
}

/** Whether the gateway could listen on the port: tried on 127.0.0.1, where the gateway listens. */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

/** The first free port after `taken`, or undefined when none of the next few is free. */
export async function findFreePort(taken: number): Promise<number | undefined> {
  for (let port = taken + 1; port <= Math.min(taken + FREE_PORT_TRIES, 65535); port++) {
    if (await portIsFree(port)) return port;
  }
  return undefined;
}
