export type QuickBillActivity = "miniGolf" | "chipping";
export type QuickBillDuration = "halfHour" | "oneHour";

export interface QuickBillSelection {
  activity: QuickBillActivity;
  duration: QuickBillDuration;
  individualGuests: number;
  familyPackages: number;
}

export interface QuickBillQuote {
  baseAmount: number;
  serviceCharge: number;
  beforeVatTotal: number;
  vatAmount: number;
  invoiceTotal: number;
  minimumGuests: number;
  maximumGuests: number;
}

export const QUICK_BILL_RATES = {
  miniGolfPerGuestPerHour: 250_000,
  miniGolfFamilyPerHour: 900_000,
  chippingPerGuestHalfHour: 130_000,
  chippingPerGuestPerHour: 200_000,
  serviceChargeRate: 0.05,
  vatRate: 0.08,
} as const;

export function calculateQuickBillQuote(
  selection: QuickBillSelection,
): QuickBillQuote {
  const { activity, duration, individualGuests, familyPackages } = selection;

  if (
    !Number.isInteger(individualGuests) ||
    individualGuests < 0 ||
    !Number.isInteger(familyPackages) ||
    familyPackages < 0
  ) {
    throw new RangeError("Guest and family package counts must be non-negative integers.");
  }

  if (activity === "chipping" && familyPackages > 0) {
    throw new RangeError("Family packages are only available for mini golf.");
  }

  const durationFactor = duration === "halfHour" ? 0.5 : 1;
  const individualRate =
    activity === "miniGolf"
      ? QUICK_BILL_RATES.miniGolfPerGuestPerHour * durationFactor
      : duration === "halfHour"
        ? QUICK_BILL_RATES.chippingPerGuestHalfHour
        : QUICK_BILL_RATES.chippingPerGuestPerHour;
  const familyRate = QUICK_BILL_RATES.miniGolfFamilyPerHour * durationFactor;
  const baseAmount =
    individualGuests * individualRate + familyPackages * familyRate;

  if (baseAmount <= 0) {
    throw new RangeError("A quote must include at least one guest or family package.");
  }

  const serviceCharge = Math.round(
    baseAmount * QUICK_BILL_RATES.serviceChargeRate,
  );
  const beforeVatTotal = baseAmount + serviceCharge;
  const vatAmount = Math.round(beforeVatTotal * QUICK_BILL_RATES.vatRate);

  return {
    baseAmount,
    serviceCharge,
    beforeVatTotal,
    vatAmount,
    invoiceTotal: beforeVatTotal + vatAmount,
    minimumGuests: individualGuests + familyPackages * 4,
    maximumGuests: individualGuests + familyPackages * 5,
  };
}
