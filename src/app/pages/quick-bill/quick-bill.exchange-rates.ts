export const QUICK_BILL_CURRENCIES = ["USD", "JPY", "KRW", "CNY"] as const;
export type QuickBillCurrency = (typeof QUICK_BILL_CURRENCIES)[number];

export interface QuickBillExchangeRateSnapshot {
  updatedAt: string;
  nextUpdateUnix: number;
  rates: Record<QuickBillCurrency, number>;
}

const CACHE_KEY = "golf-note.quick-bill.exchange-rates.v1";
const EXCHANGE_RATE_URL = "https://open.er-api.com/v6/latest/VND";

export async function fetchQuickBillExchangeRates(): Promise<QuickBillExchangeRateSnapshot> {
  const response = await fetch(EXCHANGE_RATE_URL, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Exchange-rate service returned HTTP ${response.status}.`);
  }

  return parseQuickBillExchangeRates(await response.json());
}

export function parseQuickBillExchangeRates(
  value: unknown,
): QuickBillExchangeRateSnapshot {
  if (
    !isRecord(value) ||
    value["result"] !== "success" ||
    value["base_code"] !== "VND"
  ) {
    throw new Error("Exchange-rate service returned an invalid VND response.");
  }

  const rates = value["rates"];
  if (!isRecord(rates)) {
    throw new Error("Exchange-rate response is missing currency rates.");
  }

  const parsedRates = {} as Record<QuickBillCurrency, number>;
  for (const currency of QUICK_BILL_CURRENCIES) {
    const rate = rates[currency];
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
      throw new Error(`Exchange-rate response has no valid ${currency} rate.`);
    }
    parsedRates[currency] = rate;
  }

  const updatedAt = value["time_last_update_utc"];
  const nextUpdateUnix = value["time_next_update_unix"];
  if (
    typeof updatedAt !== "string" ||
    !Number.isFinite(Date.parse(updatedAt)) ||
    typeof nextUpdateUnix !== "number" ||
    !Number.isFinite(nextUpdateUnix) ||
    nextUpdateUnix <= 0
  ) {
    throw new Error("Exchange-rate response has invalid update timestamps.");
  }

  return { updatedAt, nextUpdateUnix, rates: parsedRates };
}

export function readCachedQuickBillExchangeRates(): QuickBillExchangeRateSnapshot | null {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    return cached ? parseQuickBillExchangeRates(JSON.parse(cached)) : null;
  } catch {
    return null;
  }
}

export function cacheQuickBillExchangeRates(
  snapshot: QuickBillExchangeRateSnapshot,
): void {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        result: "success",
        base_code: "VND",
        time_last_update_utc: snapshot.updatedAt,
        time_next_update_unix: snapshot.nextUpdateUnix,
        rates: snapshot.rates,
      }),
    );
  } catch {
    // The live rate remains usable when browser storage is unavailable.
  }
}

export function quickBillExchangeRatesAreFresh(
  snapshot: QuickBillExchangeRateSnapshot,
  now = Date.now(),
): boolean {
  return snapshot.nextUpdateUnix * 1000 > now;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
