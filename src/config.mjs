export const NETWORK = "eip155:56";
export const FACILITATOR_ORIGIN = "https://facilitator.payai.network";
// BNB Chain USDC uses Permit2, not native USDC EIP-3009.
export const ASSET = "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d";
export const AMOUNT = "10000000000000000"; // 0.01 USDC, 18 decimals on BNB Chain.
import { catalog } from "./intel.mjs";
export const PATHS = [
  ...Object.keys(catalog),
  "/v1/data-check",
  "/v1/delivery-check",
];
export function loadConfig(env = {}) {
  const payTo = env.X402_PAY_TO ?? "";
  const origin = env.PUBLIC_ORIGIN ?? "";
  let safeOrigin = false;
  try {
    const url = new URL(origin);
    safeOrigin =
      url.protocol === "https:" &&
      url.origin === origin &&
      !url.username &&
      !url.password;
  } catch {}
  const validPayee =
    /^0x[0-9a-fA-F]{40}$/.test(payTo) && !/^0x0{40}$/.test(payTo);
  const enabled = env.PAYMENTS_ENABLED === "true";
  const ready =
    safeOrigin && validPayee && env.FACILITATOR_MODE === "payai-free";
  return {
    enabled,
    discovery: env.DISCOVERY_ENABLED === "true",
    ready,
    origin,
    payTo,
  };
}
