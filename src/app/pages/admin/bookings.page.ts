import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import {
  Component,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { IconComponent } from "../../core/ui/icon/icon.component";
import { ToastService } from "../../core/ui/toast.service";

interface Booking {
  id: string;
  roomNumber: string;
  customerName: string | null;
  scheduledAt: string;
  guestCount: number;
  note: string | null;
  paymentMethod: "ROOM" | "CASH";
  createdByName: string;
  status: "BOOKED" | "COMPLETED" | "CANCELLED";
}

interface BookingDayGroup {
  date: string;
  label: string;
  bookings: Booking[];
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  statusMessage?: string;
}

function getVietnamDateParts(value: string): {
  key: string;
  label: string;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(
    parts.map(({ type, value: partValue }) => [type, partValue]),
  );
  const year = fields["year"];
  const month = fields["month"];
  const day = fields["day"];
  return {
    key: `${year}-${month}-${day}`,
    label: `${month}/${day}/${year}`,
  };
}

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: "./bookings.page.html",
})
export default class AdminBookingsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly bookings = signal<Booking[]>([]);
  readonly selectedBooking = signal<Booking | null>(null);
  readonly reminderMinutes = signal(15);
  readonly upcomingOnly = signal(false);
  readonly paymentFilter = signal<"ALL" | "ROOM" | "CASH">("ALL");
  readonly isLoading = signal(false);
  readonly isSavingSettings = signal(false);
  readonly isDeleting = signal(false);

  readonly hasActiveFilter = computed(
    () => this.upcomingOnly() || this.paymentFilter() !== "ALL",
  );
  readonly totalBookings = computed(() => this.bookings().length);
  readonly bookingDayCount = computed(
    () =>
      new Set(
        this.bookings().map(
          (booking) => getVietnamDateParts(booking.scheduledAt).key,
        ),
      ).size,
  );
  readonly totalGuests = computed(() =>
    this.bookings().reduce((total, booking) => total + booking.guestCount, 0),
  );
  readonly upcomingBookingCount = computed(() => {
    const now = Date.now();
    return this.bookings().filter(
      (booking) => new Date(booking.scheduledAt).getTime() >= now,
    ).length;
  });
  readonly roomPaymentCount = computed(
    () =>
      this.bookings().filter((booking) => booking.paymentMethod === "ROOM")
        .length,
  );
  readonly cashPaymentCount = computed(
    () =>
      this.bookings().filter((booking) => booking.paymentMethod === "CASH")
        .length,
  );
  readonly bookingGroups = computed<BookingDayGroup[]>(() => {
    const groups = new Map<string, BookingDayGroup>();
    const now = Date.now();
    const filteredBookings = this.bookings().filter((booking) => {
      if (this.upcomingOnly() && new Date(booking.scheduledAt).getTime() < now) {
        return false;
      }
      return (
        this.paymentFilter() === "ALL" ||
        booking.paymentMethod === this.paymentFilter()
      );
    });
    for (const booking of filteredBookings) {
      const { key, label } = getVietnamDateParts(booking.scheduledAt);
      const group = groups.get(key) ?? {
        date: key,
        label,
        bookings: [],
      };
      group.bookings.push(booking);
      groups.set(key, group);
    }
    return [...groups.values()];
  });

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadBookings(), this.loadSettings()]);
  }

  async loadBookings(): Promise<void> {
    this.isLoading.set(true);
    try {
      const response = await firstValueFrom(
        this.http.get<ApiResponse<Booking[]>>(
          "/api/v1/bookings?scope=all",
          { withCredentials: true },
        ),
      );
      this.bookings.set(response.data);
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể tải booking."));
    } finally {
      this.isLoading.set(false);
    }
  }

  showAllBookings(): void {
    this.upcomingOnly.set(false);
    this.paymentFilter.set("ALL");
    document
      .getElementById("booking-list")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  showUpcomingBookings(): void {
    this.paymentFilter.set("ALL");
    this.upcomingOnly.update((value) => !value);
  }

  showPaymentBookings(method: "ROOM" | "CASH"): void {
    this.upcomingOnly.set(false);
    this.paymentFilter.set(method);
    document
      .getElementById("booking-list")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async loadSettings(): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get<ApiResponse<{ reminderMinutes: number }>>(
          "/api/v1/bookings/settings",
          { withCredentials: true },
        ),
      );
      this.reminderMinutes.set(response.data.reminderMinutes);
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể tải cài đặt nhắc hẹn."));
    }
  }

  async saveSettings(): Promise<void> {
    this.isSavingSettings.set(true);
    try {
      const response = await firstValueFrom(
        this.http.patch<ApiResponse<{ reminderMinutes: number }>>(
          "/api/v1/bookings/settings",
          { reminderMinutes: this.reminderMinutes() },
          { withCredentials: true },
        ),
      );
      this.reminderMinutes.set(response.data.reminderMinutes);
      this.toast.success(
        response.data.reminderMinutes === 0
          ? "Đã tắt nhắc booking."
          : `Đã đặt nhắc khách trước ${response.data.reminderMinutes} phút.`,
      );
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể lưu cài đặt."));
    } finally {
      this.isSavingSettings.set(false);
    }
  }

  async deleteBooking(booking: Booking): Promise<void> {
    if (!window.confirm(`Xóa booking phòng ${booking.roomNumber}?`)) return;
    this.isDeleting.set(true);
    try {
      await firstValueFrom(
        this.http.delete(`/api/v1/bookings/${encodeURIComponent(booking.id)}`, {
          withCredentials: true,
        }),
      );
      this.toast.success("Đã xóa booking.");
      if (this.selectedBooking()?.id === booking.id) {
        this.selectedBooking.set(null);
      }
      await this.loadBookings();
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể xóa booking."));
    } finally {
      this.isDeleting.set(false);
    }
  }

  async cleanDay(group: BookingDayGroup): Promise<void> {
    const count = group.bookings.length;
    if (
      count === 0 ||
      !window.confirm(
        `Xóa toàn bộ ${count} booking ngày ${group.label}? Thao tác này không thể hoàn tác.`,
      )
    ) {
      return;
    }
    this.isDeleting.set(true);
    try {
      const date = encodeURIComponent(group.date);
      const response = await firstValueFrom(
        this.http.delete<ApiResponse<{ deletedCount: number }>>(
          `/api/v1/bookings/cleanup?date=${date}`,
          { withCredentials: true },
        ),
      );
      this.toast.success(`Đã dọn ${response.data.deletedCount} booking.`);
      if (
        this.selectedBooking() &&
        group.bookings.some(
          (booking) => booking.id === this.selectedBooking()?.id,
        )
      ) {
        this.selectedBooking.set(null);
      }
      await this.loadBookings();
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể dọn booking."));
    } finally {
      this.isDeleting.set(false);
    }
  }

  openBooking(booking: Booking): void {
    this.selectedBooking.set(booking);
  }

  closeBooking(): void {
    this.selectedBooking.set(null);
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    this.closeBooking();
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (
      typeof error === "object" &&
      error !== null &&
      "error" in error &&
      typeof error.error === "object" &&
      error.error !== null &&
      "statusMessage" in error.error &&
      typeof error.error.statusMessage === "string"
    ) {
      return error.error.statusMessage;
    }
    return fallback;
  }
}
