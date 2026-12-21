import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { IconComponent } from "../../core/ui/icon/icon.component";
import { ToastService } from "../../core/ui/toast.service";
import { LanguageService } from "../../core/i18n/language.service";
import { AuthService } from "../../core/auth/auth.service";

interface SaleLine {
  id: string;
  quantity: number | string;
  unitPrice: number | string;
  totalPrice: number | string;
  item: { name: string; sku: string; unit: string };
}

interface SaleRecord {
  id: string;
  status?: "COMPLETED" | "CANCELLED";
  customerType: "ROOM" | "EXTERNAL";
  roomNumber?: string | null;
  customerName?: string | null;
  totalAmount: number | string;
  soldAt: string;
  items: SaleLine[];
}

interface SaleResponse {
  success: boolean;
  data: {
    items: SaleRecord[];
    summary: { totalSales: number; totalAmount: number | string };
    pagination: { total: number; totalPages: number };
  };
  statusMessage?: string;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  statusMessage?: string;
}

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: "./sales-history.page.html",
})
export default class SalesHistoryPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  readonly languageService = inject(LanguageService);
  private readonly authService = inject(AuthService);
  readonly canReturnSales = computed(() => {
    const roles = this.authService
      .currentUser()
      ?.roles?.map((role) => role.toUpperCase());
    return roles?.includes("ADMIN") || roles?.includes("SUPER_ADMIN") || false;
  });
  readonly isReturning = signal("");

  readonly sales = signal<SaleRecord[]>([]);
  readonly totalSales = signal(0);
  readonly totalAmount = signal<number | string>(0);
  private readonly defaultMonthRange = this.currentMonthRange();
  readonly dateFrom = signal(this.defaultMonthRange.from);
  readonly dateTo = signal(this.defaultMonthRange.to);
  readonly customerType = signal("");
  readonly roomNumber = signal("");
  readonly isLoading = signal(false);
  readonly filtersOpen = signal(false);

  activeFilterCount(): number {
    let count = this.customerType() ? 1 : 0;
    if (this.roomNumber().trim()) count++;
    if (
      this.dateFrom() !== this.defaultMonthRange.from ||
      this.dateTo() !== this.defaultMonthRange.to
    ) {
      count++;
    }
    return count;
  }

  private currentMonthRange(): { from: string; to: string } {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {
      from: this.toLocalDateString(first),
      to: this.toLocalDateString(last),
    };
  }

  private toLocalDateString(value: Date): string {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  async ngOnInit(): Promise<void> {
    await this.loadSales();
  }

  async loadSales(): Promise<void> {
    this.isLoading.set(true);
    const params = new URLSearchParams({ page: "1", limit: "100" });
    if (this.dateFrom()) params.set("dateFrom", this.dateFrom());
    if (this.dateTo()) params.set("dateTo", this.dateTo());
    if (this.customerType()) params.set("customerType", this.customerType());
    if (this.roomNumber().trim())
      params.set("roomNumber", this.roomNumber().trim());

    try {
      const response = await firstValueFrom(
        this.http.get<SaleResponse>(`/api/v1/sales?${params.toString()}`, {
          withCredentials: true,
        }),
      );
      this.sales.set(response.data.items);
      this.totalSales.set(response.data.summary.totalSales);
      this.totalAmount.set(response.data.summary.totalAmount);
    } catch (error: any) {
      this.toast.error(
        error?.error?.statusMessage ?? "Không thể tải lịch sử bán hàng.",
      );
    } finally {
      this.isLoading.set(false);
    }
  }

  clearFilters(): void {
    this.dateFrom.set(this.defaultMonthRange.from);
    this.dateTo.set(this.defaultMonthRange.to);
    this.customerType.set("");
    this.roomNumber.set("");
    void this.loadSales();
  }

  async returnSale(sale: SaleRecord): Promise<void> {
    if (!this.canReturnSales()) return;
    if (
      !window.confirm(
        "Hoàn lượt bán này sẽ trả toàn bộ vật phẩm về kho và xoá lượt bán khỏi lịch sử. Tiếp tục?",
      )
    ) {
      return;
    }

    this.isReturning.set(sale.id);
    try {
      await firstValueFrom(
        this.http.delete<ApiResponse<unknown>>(
          `/api/v1/sales/${sale.id}`,
          { withCredentials: true },
        ),
      );
      this.toast.success("Đã hoàn lượt bán và trả hàng về kho.");
      await this.loadSales();
    } catch (error: any) {
      this.toast.error(
        error?.error?.statusMessage ?? "Không thể hoàn lượt bán.",
      );
    } finally {
      this.isReturning.set("");
    }
  }

  customerLabel(sale: SaleRecord): string {
    return sale.customerType === "ROOM"
      ? `Phòng ${sale.roomNumber ?? "-"}`
      : sale.customerName || "Khách bên ngoài";
  }

  price(value: number | string): number {
    return Number(value);
  }
}
