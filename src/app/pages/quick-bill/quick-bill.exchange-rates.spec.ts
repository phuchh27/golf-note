import { describe, expect, it } from "vitest";

import {
  parseQuickBillExchangeRates,
  quickBillExchangeRatesAreFresh,
} from "./quick-bill.exchange-rates";

const validPayload = {
  result: "success",
  base_code: "VND",
  time_last_update_utc: "Sat, 19 Dec 2026 00:02:31 +0000",
  time_next_update_unix: 1_797_725_501,
  rates: {
    USD: 0.000038,
    JPY: 0.006215,
    KRW: 0.051712,
    CNY: 0.000257,
  },
};

describe("Quick Bill exchange rates", () => {
  it("parses and validates the VND conversion rates", () => {
    expect(parseQuickBillExchangeRates(validPayload)).toEqual({
      updatedAt: validPayload.time_last_update_utc,
      nextUpdateUnix: validPayload.time_next_update_unix,
      rates: {
        USD: 0.000038,
        JPY: 0.006215,
        KRW: 0.051712,
        CNY: 0.000257,
      },
    });
  });

  it("rejects incomplete or invalid currency data", () => {
    expect(() =>
      parseQuickBillExchangeRates({
        ...validPayload,
        rates: { ...validPayload.rates, KRW: 0 },
      }),
    ).toThrow("KRW");
  });

  it("detects when a cached rate snapshot needs refreshing", () => {
    const snapshot = parseQuickBillExchangeRates(validPayload);

    expect(quickBillExchangeRatesAreFresh(snapshot, 1_797_725_500_000)).toBe(true);
    expect(quickBillExchangeRatesAreFresh(snapshot, 1_797_725_501_000)).toBe(false);
  });
});
