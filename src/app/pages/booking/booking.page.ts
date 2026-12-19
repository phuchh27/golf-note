import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit, inject, signal } from "@angular/core";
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
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  statusMessage?: string;
}

interface BookingForm {
  roomNumber: string;
  customerName: string;
  scheduledAt: string;
  guestCount: number;
  note: string;
  paymentMethod: "ROOM" | "CASH";
}

function defaultBookingTime(): string {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: "./booking.page.html",
})
export default class BookingPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly bookings = signal<Booking[]>([]);
  readonly isLoading = signal(false);
  readonly isSaving = signal(false);
  readonly form = signal<BookingForm>({
    roomNumber: "",
    customerName: "",
    scheduledAt: defaultBookingTime(),
    guestCount: 1,
    note: "",
    paymentMethod: "ROOM",
  });

  async ngOnInit(): Promise<void> {
    await this.loadBookings();
  }

  setFormField<K extends keyof BookingForm>(
    field: K,
    value: BookingForm[K],
  ): void {
    this.form.update((current) => ({ ...current, [field]: value }));
  }

  async loadBookings(): Promise<void> {
    this.isLoading.set(true);
    try {
      const response = await firstValueFrom(
        this.http.get<ApiResponse<Booking[]>>("/api/v1/bookings", {
          withCredentials: true,
        }),
      );
      this.bookings.set(response.data);
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể tải booking."));
    } finally {
      this.isLoading.set(false);
    }
  }

  async createBooking(): Promise<void> {
    const form = this.form();
    this.isSaving.set(true);
    try {
      await firstValueFrom(
        this.http.post<ApiResponse<Booking>>(
          "/api/v1/bookings",
          {
            ...form,
            scheduledAt: new Date(form.scheduledAt).toISOString(),
          },
          { withCredentials: true },
        ),
      );
      this.toast.success("Đã tạo booking.");
      this.form.set({
        roomNumber: "",
        customerName: "",
        scheduledAt: defaultBookingTime(),
        guestCount: 1,
        note: "",
        paymentMethod: "ROOM",
      });
      await this.loadBookings();
    } catch (error) {
      this.toast.error(this.errorMessage(error, "Không thể tạo booking."));
    } finally {
      this.isSaving.set(false);
    }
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
