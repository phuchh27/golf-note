import { DatePipe, DecimalPipe } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, inject, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { IconComponent } from "../../core/ui/icon/icon.component";
import { ToastService } from "../../core/ui/toast.service";

type ExpiryFilter = "ALL" | "EXPIRED" | "UPCOMING" | "ORPHAN";
type ExpiryStatus = "ORPHAN" | "EXPIRED" | "UPCOMING" | "OK";

interface ExpiryLot {
  id: string;
  itemId: string;
  itemName: string | null;
  sku: string | null;
  categoryName: string | null;
  batchCode: string | null;
  expiresAt: string;
  receivedAt: string;
  quantity: number;
  status: ExpiryStatus;
  canDelete: boolean;
}

interface ExpirySummary {
  total: number;
  expired: number;
  upcoming: number;
  orphaned: number;
}

interface ExpiryListResponse {
  success: boolean;
  items: ExpiryLot[];
  summary: ExpirySummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Component({
  selector: "app-inventory-manager-page",
  standalone: true,
  imports: [DatePipe, DecimalPipe, RouterLink, IconComponent],
  templateUrl: "./inventory-manager.page.html",
})
export default class InventoryManagerPage {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly items = signal<ExpiryLot[]>([]);
  readonly summary = signal<ExpirySummary>({
    total: 0,
    expired: 0,
    upcoming: 0,
    orphaned: 0,
  });
  readonly filter = signal<ExpiryFilter>("ALL");
  readonly page = signal(1);
  readonly totalPages = signal(0);
  readonly totalItems = signal(0);
  readonly loading = signal(true);
  readonly busyId = signal<string | null>(null);

  constructor() {
    void this.loadExpiryLots();
  }

  async loadExpiryLots(): Promise<void> {
    this.loading.set(true);
    try {
      const result = await firstValueFrom(
        this.http.get<ExpiryListResponse>(
          `/api/v1/admin/inventory/expiries?filter=${this.filter()}&page=${this.page()}&limit=20`,
        ),
      );
      this.items.set(result.items);
      this.summary.set(result.summary);
      this.page.set(result.pagination.page);
      this.totalPages.set(result.pagination.totalPages);
      this.totalItems.set(result.pagination.total);
    } catch (error) {
      console.error("[InventoryManagerPage] Failed to load expiry lots", error);
      this.toast.error("Không thể tải danh sách HSD.");
    } finally {
      this.loading.set(false);
    }
  }

  async setFilter(filter: ExpiryFilter): Promise<void> {
    this.filter.set(filter);
    this.page.set(1);
    await this.loadExpiryLots();
  }

  async changePage(page: number): Promise<void> {
    if (page < 1 || page > this.totalPages()) return;
    this.page.set(page);
    await this.loadExpiryLots();
  }

  async deleteExpiry(lot: ExpiryLot): Promise<void> {
    if (!lot.canDelete || this.busyId()) return;

    const confirmed = window.confirm(
      "Xóa bản ghi HSD mồ côi này? Chỉ bản ghi không có vật phẩm, tồn kho hoặc lịch sử liên quan mới được xóa.",
    );
    if (!confirmed) return;

    this.busyId.set(lot.id);
    try {
      await firstValueFrom(
        this.http.delete(
          `/api/v1/admin/inventory/expiries/${encodeURIComponent(lot.id)}`,
        ),
      );
      this.toast.success("Đã xóa bản ghi HSD mồ côi.");
      await this.loadExpiryLots();
    } catch (error) {
      console.error("[InventoryManagerPage] Failed to delete orphan expiry", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busyId.set(null);
    }
  }

  private errorMessage(error: unknown): string {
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
    return "Không thể xóa bản ghi HSD.";
  }
}
