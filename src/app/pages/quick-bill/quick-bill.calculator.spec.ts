import { describe, expect, it } from "vitest";

import { calculateQuickBillQuote } from "./quick-bill.calculator";

describe("calculateQuickBillQuote", () => {
  it("calculates mini golf for one guest at the hourly rate with service and invoice VAT", () => {
    expect(
      calculateQuickBillQuote({
        activity: "miniGolf",
        duration: "oneHour",
        individualGuests: 1,
        familyPackages: 0,
      }),
    ).toEqual({
      baseAmount: 250_000,
      serviceCharge: 12_500,
      beforeVatTotal: 262_500,
      vatAmount: 21_000,
      invoiceTotal: 283_500,
      minimumGuests: 1,
      maximumGuests: 1,
    });
  });

  it("applies half-hour mini golf rates to individual guests and family packages", () => {
    const quote = calculateQuickBillQuote({
      activity: "miniGolf",
      duration: "halfHour",
      individualGuests: 1,
      familyPackages: 1,
    });

    expect(quote.baseAmount).toBe(575_000);
    expect(quote.minimumGuests).toBe(5);
    expect(quote.maximumGuests).toBe(6);
  });

  it("adds individual mini golf rates to a family package", () => {
    const quote = calculateQuickBillQuote({
      activity: "miniGolf",
      duration: "oneHour",
      individualGuests: 2,
      familyPackages: 1,
    });

    expect(quote.baseAmount).toBe(1_400_000);
    expect(quote.serviceCharge).toBe(70_000);
    expect(quote.vatAmount).toBe(117_600);
    expect(quote.invoiceTotal).toBe(1_587_600);
  });

  it("uses the chipping-specific half-hour rate", () => {
    const quote = calculateQuickBillQuote({
      activity: "chipping",
      duration: "halfHour",
      individualGuests: 2,
      familyPackages: 0,
    });

    expect(quote.baseAmount).toBe(260_000);
    expect(quote.beforeVatTotal).toBe(273_000);
    expect(quote.invoiceTotal).toBe(294_840);
  });

  it("rejects empty or invalid selections", () => {
    expect(() =>
      calculateQuickBillQuote({
        activity: "miniGolf",
        duration: "oneHour",
        individualGuests: 0,
        familyPackages: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateQuickBillQuote({
        activity: "chipping",
        duration: "oneHour",
        individualGuests: 1,
        familyPackages: 1,
      }),
    ).toThrow(RangeError);
  });
});
