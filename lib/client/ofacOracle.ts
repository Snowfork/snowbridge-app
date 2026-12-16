// Client-side OFAC screening via the Chainalysis on-chain sanctions oracle,
// with optional keyless CORS HTTP screening via NEXT_PUBLIC_SANCTIONS_API_URL.
//
// Note: Chainalysis stopped updating 0x40C5…C8fb in March 2026. To screen
// against live updates from a static/IPFS bundle without shipping a secret key,
// set NEXT_PUBLIC_SANCTIONS_API_URL (e.g. https://eaglevirtual.com, keyless GET
// with wildcard CORS covering 10 official government sanctions lists) or point
// ORACLE_ADDRESS at another actively maintained isSanctioned(address) contract.
//
// Coverage is EVM-only: non-EVM addresses (e.g. Substrate SS58) resolve to
// false without any network call.
import { ethers } from "ethers";

const ORACLE_ADDRESS = "0x40C57923924B5c5c5455c48D93317139ADDaC8fb";
const ORACLE_ABI = ["function isSanctioned(address) view returns (bool)"];
const HTTP_TIMEOUT_MS = 5_000;

let oracle: ethers.Contract | null = null;

function getOracle(): ethers.Contract {
  if (oracle) return oracle;

  const key = process.env.NEXT_PUBLIC_ALCHEMY_KEY;
  const provider = key
    ? new ethers.JsonRpcProvider(`https://eth-mainnet.g.alchemy.com/v2/${key}`)
    : ethers.getDefaultProvider(1);

  oracle = new ethers.Contract(ORACLE_ADDRESS, ORACLE_ABI, provider);
  return oracle;
}

async function fetchSanctionsApi(
  baseUrl: string,
  address: string,
): Promise<boolean> {
  let base: URL;
  try {
    base = new URL(baseUrl.trim());
  } catch {
    throw new Error("NEXT_PUBLIC_SANCTIONS_API_URL must be a valid https:// URL");
  }
  if (base.protocol !== "https:" || base.username || base.password) {
    throw new Error("NEXT_PUBLIC_SANCTIONS_API_URL must use an https:// origin without credentials");
  }
  const basePath = base.pathname.replace(/\/+$/, "");
  const endpoint = new URL(base.origin);
  endpoint.pathname = `${basePath}/v1/check/${encodeURIComponent(address)}`;
  endpoint.searchParams.set("only", "sanctions");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    // Keyless browser GET only — never send Authorization headers from a static bundle.
    const res = await fetch(
      endpoint.toString(),
      {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      throw new Error(`Sanctions API HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      sanctions?: { complete?: unknown; status?: unknown };
    };
    if (payload.sanctions?.complete !== true) {
      throw new Error("Sanctions API response was incomplete");
    }
    if (payload.sanctions.status === "SANCTIONED") {
      return true;
    }
    if (
      payload.sanctions.status === "NONE" ||
      payload.sanctions.status === "UNSANCTIONED"
    ) {
      return false;
    }
    throw new Error(
      `Unexpected sanctions API status: ${String(payload.sanctions.status)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

// Screening is intentionally fail-closed: validateOFAC blocks the transfer if
// this rejects. Retry a few times with backoff on transient network hiccups
// before giving up.
async function callIsSanctioned(address: string): Promise<boolean> {
  const apiBase = process.env.NEXT_PUBLIC_SANCTIONS_API_URL?.trim();
  const check = apiBase
    ? () => fetchSanctionsApi(apiBase, address)
    : () => getOracle().isSanctioned(address) as Promise<boolean>;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await check();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
  throw lastError;
}

// Returns true if the address is on the sanctions list. Non-EVM addresses
// (e.g. Substrate SS58) can't be screened by the oracle and resolve to false.
export async function isAddressSanctioned(address: string): Promise<boolean> {
  if (!ethers.isAddress(address)) {
    return false;
  }
  return callIsSanctioned(address);
}
