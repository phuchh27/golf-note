import { CommonModule, isPlatformBrowser } from "@angular/common";
import {
  Component,
  OnInit,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from "@angular/core";

import { LanguageService } from "../../core/i18n/language.service";
import { IconComponent } from "../../core/ui/icon/icon.component";
import {
  calculateQuickBillQuote,
  QUICK_BILL_RATES,
  type QuickBillActivity,
  type QuickBillDuration,
  type QuickBillQuote,
  type QuickBillSelection,
} from "./quick-bill.calculator";
import {
  cacheQuickBillExchangeRates,
  fetchQuickBillExchangeRates,
  QUICK_BILL_CURRENCIES,
  quickBillExchangeRatesAreFresh,
  readCachedQuickBillExchangeRates,
  type QuickBillCurrency,
  type QuickBillExchangeRateSnapshot,
} from "./quick-bill.exchange-rates";

interface QuickBillScenario extends QuickBillSelection {
  id: string;
  label: string;
  quote: QuickBillQuote;
}

@Component({
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: "./quick-bill.page.html",
})
export default class QuickBillPage implements OnInit {
  readonly languageService = inject(LanguageService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly activity = signal<QuickBillActivity>("miniGolf");
  readonly duration = signal<QuickBillDuration>("oneHour");
  readonly individualGuests = signal(1);
  readonly familyPackages = signal(0);
  readonly selectedScenarioId = signal("individual-1");
  readonly isGuestPreviewOpen = signal(false);
  readonly exchangeRates = signal<Record<QuickBillCurrency, number> | null>(
    null,
  );
  readonly exchangeRatesUpdatedAt = signal<string | null>(null);
  readonly isLoadingExchangeRates = signal(false);
  readonly exchangeRateError = signal<"unavailable" | "stale" | null>(null);

  readonly selection = computed<QuickBillSelection>(() => ({
    activity: this.activity(),
    duration: this.duration(),
    individualGuests: this.individualGuests(),
    familyPackages: this.familyPackages(),
  }));

  readonly quote = computed(() => calculateQuickBillQuote(this.selection()));

  readonly scenarios = computed<QuickBillScenario[]>(() => {
    const activity = this.activity();
    const duration = this.duration();
    const choices =
      activity === "miniGolf"
        ? [
            { id: "individual-1", individualGuests: 1, familyPackages: 0 },
            { id: "individual-2", individualGuests: 2, familyPackages: 0 },
            { id: "individual-3", individualGuests: 3, familyPackages: 0 },
            { id: "family-1", individualGuests: 0, familyPackages: 1 },
            { id: "family-plus-1", individualGuests: 1, familyPackages: 1 },
            { id: "family-plus-2", individualGuests: 2, familyPackages: 1 },
            { id: "family-plus-3", individualGuests: 3, familyPackages: 1 },
          ]
        : [1, 2, 3, 4, 5].map((individualGuests) => ({
            id: `individual-${individualGuests}`,
            individualGuests,
            familyPackages: 0,
          }));

    return choices.map((choice) => {
      const selection = { activity, duration, ...choice };
      return {
        ...selection,
        label: this.scenarioLabel(
          choice.individualGuests,
          choice.familyPackages,
        ),
        quote: calculateQuickBillQuote(selection),
      };
    });
  });

  readonly selectedScenarioLabel = computed(() =>
    this.scenarioLabel(this.individualGuests(), this.familyPackages()),
  );

  readonly guestRange = computed(() => {
    const { minimumGuests, maximumGuests } = this.quote();
    const guestLabel =
      maximumGuests === 1
        ? this.languageService.dictionary().quickBill.guest
        : this.languageService.dictionary().quickBill.guests;

    return minimumGuests === maximumGuests
      ? `${minimumGuests} ${guestLabel}`
      : `${minimumGuests}–${maximumGuests} ${guestLabel}`;
  });

  readonly rateSummary = computed(() => {
    const activity = this.activity();
    const duration = this.duration();
    const dictionary = this.languageService.dictionary().quickBill;

    if (activity === "miniGolf") {
      const durationFactor = duration === "halfHour" ? 0.5 : 1;
      const individualRate =
        QUICK_BILL_RATES.miniGolfPerGuestPerHour * durationFactor;
      const familyRate =
        QUICK_BILL_RATES.miniGolfFamilyPerHour * durationFactor;
      return `${this.formatVnd(individualRate)} ${dictionary.perGuest} · ${this.formatVnd(familyRate)} ${dictionary.perFamily}`;
    }

    const chippingRate =
      duration === "halfHour"
        ? QUICK_BILL_RATES.chippingPerGuestHalfHour
        : QUICK_BILL_RATES.chippingPerGuestPerHour;
    return `${this.formatVnd(chippingRate)} ${dictionary.perGuest}`;
  });

  readonly foreignTotals = computed(() => {
    const rates = this.exchangeRates();
    if (!rates) return [];

    return QUICK_BILL_CURRENCIES.map((currency) => ({
      currency,
      amount: this.quote().invoiceTotal * rates[currency],
    }));
  });

  readonly formattedExchangeRateDate = computed(() => {
    const updatedAt = this.exchangeRatesUpdatedAt();
    if (!updatedAt) return "";

    const locale =
      this.languageService.language() === "vi" ? "vi-VN" : "en-US";
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date(updatedAt));
  });

  readonly exchangeRateStatus = computed(() => {
    const dictionary = this.languageService.dictionary().quickBill;
    if (this.isLoadingExchangeRates()) return dictionary.fxLoading;

    if (this.exchangeRateError() === "unavailable") {
      return dictionary.fxUnavailable;
    }

    if (this.exchangeRateError() === "stale") {
      return `${dictionary.fxStale} ${this.formattedExchangeRateDate()}.`;
    }

    if (!this.formattedExchangeRateDate()) return dictionary.fxLoading;

    return `${dictionary.fxUpdated} ${this.formattedExchangeRateDate()}.`;
  });

  ngOnInit(): void {
    if (this.isBrowser) void this.loadExchangeRates();
  }

  chooseActivity(activity: QuickBillActivity): void {
    if (activity === this.activity()) return;

    this.activity.set(activity);
    this.individualGuests.set(1);
    this.familyPackages.set(0);
    this.selectedScenarioId.set("individual-1");
  }

  chooseDuration(duration: QuickBillDuration): void {
    this.duration.set(duration);
  }

  selectScenario(scenario: QuickBillScenario): void {
    this.individualGuests.set(scenario.individualGuests);
    this.familyPackages.set(scenario.familyPackages);
    this.selectedScenarioId.set(scenario.id);
  }

  changeIndividualGuests(delta: number): void {
    const minimum = this.familyPackages() > 0 ? 0 : 1;
    this.individualGuests.update((count) =>
      Math.max(minimum, Math.min(99, count + delta)),
    );
    this.selectedScenarioId.set("custom");
  }

  changeFamilyPackages(delta: number): void {
    const minimum = this.individualGuests() > 0 ? 0 : 1;
    this.familyPackages.update((count) =>
      Math.max(minimum, Math.min(20, count + delta)),
    );
    this.selectedScenarioId.set("custom");
  }

  formatVnd(amount: number): string {
    const locale =
      this.languageService.language() === "vi" ? "vi-VN" : "en-US";
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0,
    }).format(amount);
  }

  formatForeignCurrency(amount: number, currency: QuickBillCurrency): string {
    const locale =
      this.languageService.language() === "vi" ? "vi-VN" : "en-US";
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "JPY" || currency === "KRW" ? 0 : 2,
    }).format(amount);
  }

  async loadExchangeRates(forceRefresh = false): Promise<void> {
    const cached = readCachedQuickBillExchangeRates();
    if (cached) {
      this.applyExchangeRates(cached, !quickBillExchangeRatesAreFresh(cached));
      if (!forceRefresh && quickBillExchangeRatesAreFresh(cached)) return;
    }

    this.isLoadingExchangeRates.set(true);
    try {
      const snapshot = await fetchQuickBillExchangeRates();
      this.applyExchangeRates(snapshot, false);
      this.exchangeRateError.set(null);
      cacheQuickBillExchangeRates(snapshot);
    } catch {
      if (cached) {
        this.applyExchangeRates(cached, true);
        this.exchangeRateError.set("stale");
      } else {
        this.exchangeRates.set(null);
        this.exchangeRatesUpdatedAt.set(null);
        this.exchangeRateError.set("unavailable");
      }
    } finally {
      this.isLoadingExchangeRates.set(false);
    }
  }

  private scenarioLabel(individualGuests: number, familyPackages: number): string {
    const dictionary = this.languageService.dictionary().quickBill;
    const guestUnit =
      individualGuests === 1 ? dictionary.guest : dictionary.guests;

    if (familyPackages === 0) {
      return `${individualGuests} ${guestUnit}`;
    }

    const familyUnit =
      familyPackages === 1 ? dictionary.family : dictionary.familyPackage;
    const familyLabel = `${familyPackages} ${familyUnit}`;

    return individualGuests > 0
      ? `${familyLabel} + ${individualGuests} ${guestUnit}`
      : familyLabel;
  }

  private applyExchangeRates(
    snapshot: QuickBillExchangeRateSnapshot,
    stale: boolean,
  ): void {
    this.exchangeRates.set(snapshot.rates);
    this.exchangeRatesUpdatedAt.set(snapshot.updatedAt);
    this.exchangeRateError.set(stale ? "stale" : null);
  }
}
