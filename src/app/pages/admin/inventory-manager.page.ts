import { DatePipe, DecimalPipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { Component, computed, inject, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { IconComponent } from "../../core/ui/icon/icon.component";
import { ToastService } from "../../core/ui/toast.service";

type ExpiryFilter = "ALL" | "EXPIRED" | "UPCOMING" | "ORPHAN";
type ExpiryStatus = "ORPHAN" | "EXPIRED" | "UPCOMING" | "OK";

interface ExpiryGroup {
  itemId: string;
  itemName: string | null;
  sku: string | null;
  categoryName: string | null;
  expiryDate: string;
  quantity: number;
  lotCount: number;
  borrowedQuantity: number;
  status: ExpiryStatus;
}

interface ProductExpiryGroup {
  itemId: string;
  itemName: string | null;
  sku: string | null;
  categoryName: string | null;
  quantity: number;
  expiries: ExpiryGroup[];
}

interface ExpirySummary {
  total: number;
  expired: number;
  upcoming: number;
  orphaned: number;
}

interface ExpiryListResponse {
  success: boolean;
  items: ExpiryGroup[];
  summary: ExpirySummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface ExpiryRemoveResponse {
  success: boolean;
  disposedQuantity: number;
  clearedLots: number;
}

interface ExpiryQuantityResponse {
  success: boolean;
  quantity: number;
  previousQuantity?: number;
  lotId?: string;
  balanceAfter?: number;
}

@Component({
  selector: "app-inventory-manager-page",
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, RouterLink, IconComponent],
  templateUrl: "./inventory-manager.page.html",
})
export default class InventoryManagerPage {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly items = signal<ExpiryGroup[]>([]);
  readonly products = computed(() => {
    const groups = new Map<string, ProductExpiryGroup>();
    for (const expiry of this.items()) {
      let product = groups.get(expiry.itemId);
      if (!product) {
        product = {
          itemId: expiry.itemId,
          itemName: expiry.itemName,
          sku: expiry.sku,
          categoryName: expiry.categoryName,
          quantity: 0,
          expiries: [],
        };
        groups.set(expiry.itemId, product);
      }
      product.quantity += expiry.quantity;
      product.expiries.push(expiry);
    }
    return [...groups.values()];
  });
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
  readonly revealedExpiryKey = signal<string | null>(null);
  readonly editingExpiryKey = signal<string | null>(null);
  readonly expiryQuantityDraft = signal<number | null>(null);
  readonly addingExpiryItemId = signal<string | null>(null);
  readonly newExpiryDate = signal("");
  readonly newExpiryQuantity = signal<number | null>(null);

  private swipeStart: { key: string; x: number; y: number } | null = null;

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

  openExpiryEditor(expiry: ExpiryGroup): void {
    if (this.busyId()) return;
    this.addingExpiryItemId.set(null);
    this.revealedExpiryKey.set(null);
    this.editingExpiryKey.set(this.expiryKey(expiry));
    this.expiryQuantityDraft.set(expiry.quantity);
  }

  cancelExpiryEdit(): void {
    this.editingExpiryKey.set(null);
    this.expiryQuantityDraft.set(null);
  }

  async saveExpiryQuantity(expiry: ExpiryGroup): Promise<void> {
    const key = this.expiryKey(expiry);
    const quantity = this.expiryQuantityDraft();
    if (
      quantity === null ||
      !Number.isFinite(quantity) ||
      quantity < 0 ||
      quantity > 999_999_999.999 ||
      Math.abs(quantity - Number(quantity.toFixed(3))) > 0.0000001
    ) {
      this.toast.error("Số lượng phải từ 0 và có tối đa 3 chữ số thập phân.");
      return;
    }
    if (quantity === expiry.quantity) {
      this.cancelExpiryEdit();
      return;
    }
    if (this.busyId()) return;

    this.busyId.set(key);
    try {
      await firstValueFrom(
        this.http.patch<ExpiryQuantityResponse>(
          "/api/v1/admin/inventory/expiries",
          {
            itemId: expiry.itemId,
            expiryDate: expiry.expiryDate.slice(0, 10),
            quantity,
          },
        ),
      );
      this.cancelExpiryEdit();
      this.toast.success("Đã cập nhật tồn HSD và ghi nhận điều chỉnh vào lịch sử kho.");
      await this.loadExpiryLots();
    } catch (error) {
      console.error("[InventoryManagerPage] Failed to adjust expiry stock", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busyId.set(null);
    }
  }

  openAddExpiry(itemId: string): void {
    if (this.busyId()) return;
    this.cancelExpiryEdit();
    this.revealedExpiryKey.set(null);
    this.addingExpiryItemId.set(itemId);
    this.newExpiryDate.set("");
    this.newExpiryQuantity.set(null);
  }

  cancelAddExpiry(): void {
    this.addingExpiryItemId.set(null);
    this.newExpiryDate.set("");
    this.newExpiryQuantity.set(null);
  }

  async addExpiry(itemId: string): Promise<void> {
    const expiryDate = this.newExpiryDate();
    const quantity = this.newExpiryQuantity();
    if (!expiryDate) {
      this.toast.error("Vui lòng chọn ngày HSD.");
      return;
    }
    if (
      quantity === null ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > 999_999_999.999 ||
      Math.abs(quantity - Number(quantity.toFixed(3))) > 0.0000001
    ) {
      this.toast.error("Số lượng phải lớn hơn 0 và có tối đa 3 chữ số thập phân.");
      return;
    }
    if (this.busyId()) return;

    const key = `${itemId}:${expiryDate}`;
    this.busyId.set(key);
    try {
      await firstValueFrom(
        this.http.post<ExpiryQuantityResponse>(
          "/api/v1/admin/inventory/expiries",
          { itemId, expiryDate, quantity },
        ),
      );
      this.cancelAddExpiry();
      this.toast.success("Đã thêm HSD và ghi nhận số lượng vào lịch sử kho.");
      await this.loadExpiryLots();
    } catch (error) {
      console.error("[InventoryManagerPage] Failed to add expiry stock", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busyId.set(null);
    }
  }

  async deleteExpiry(expiry: ExpiryGroup): Promise<void> {
    const key = this.expiryKey(expiry);
    if (this.busyId()) return;
    if (expiry.borrowedQuantity > 0) {
      this.toast.error("Không thể gỡ HSD khi lô đang có hàng cho mượn chưa trả.");
      return;
    }

    const expiryDate = expiry.expiryDate.slice(0, 10);
    const quantity = new Intl.NumberFormat("vi-VN", {
      maximumFractionDigits: 3,
    }).format(expiry.quantity);
    const confirmed =
      expiry.quantity > 0
        ? window.confirm(
            `HSD ${expiryDate} còn tồn ${quantity}. Xác nhận hủy toàn bộ số hàng này và gỡ HSD khỏi quản lý? Thao tác sẽ ghi nhận phiếu xuất hủy và không thể hoàn tác.`,
          )
        : window.confirm(
            `Gỡ HSD ${expiryDate} khỏi sản phẩm này? Lô hàng và lịch sử nhập kho vẫn được giữ lại.`,
          );
    if (!confirmed) return;

    this.busyId.set(key);
    try {
      const result = await firstValueFrom(
        this.http.delete<ExpiryRemoveResponse>(
          "/api/v1/admin/inventory/expiries",
          {
            body: {
              itemId: expiry.itemId,
              expiryDate,
              disposeStock: expiry.quantity > 0,
            },
          },
        ),
      );
      this.toast.success(
        result.disposedQuantity > 0
          ? `Đã hủy ${new Intl.NumberFormat("vi-VN", {
              maximumFractionDigits: 3,
            }).format(result.disposedQuantity)} hàng và gỡ HSD. Lịch sử kho được giữ lại.`
          : "Đã gỡ HSD. Lịch sử lô hàng được giữ lại.",
      );
      await this.loadExpiryLots();
    } catch (error) {
      console.error("[InventoryManagerPage] Failed to remove expiry", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busyId.set(null);
    }
  }

  expiryKey(expiry: ExpiryGroup): string {
    return `${expiry.itemId}:${expiry.expiryDate.slice(0, 10)}`;
  }

  startExpirySwipe(event: PointerEvent, expiry: ExpiryGroup): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest("button, a, input, select, textarea")
    ) {
      return;
    }

    const key = this.expiryKey(expiry);
    if (this.revealedExpiryKey() !== key) {
      this.revealedExpiryKey.set(null);
    }
    this.swipeStart = { key, x: event.clientX, y: event.clientY };
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  endExpirySwipe(event: PointerEvent, expiry: ExpiryGroup): void {
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start || start.key !== this.expiryKey(expiry)) return;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY)) return;

    const key = start.key;
    if (deltaX < 0) {
      this.revealedExpiryKey.set(key);
    } else if (this.revealedExpiryKey() === key) {
      this.revealedExpiryKey.set(null);
    }
  }

  cancelExpirySwipe(): void {
    this.swipeStart = null;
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
      const messages: Record<string, string> = {
        STOCK_RESERVED_BY_LOAN:
          "Không thể giảm tồn thấp hơn số lượng đang được mượn chưa trả.",
        STOCK_BALANCE_MISMATCH:
          "Số tồn của lô không khớp với tồn kho tổng. Hãy kiểm tra tồn kho trước khi điều chỉnh.",
        STOCK_BALANCE_CHANGED:
          "Tồn kho vừa được cập nhật bởi người khác. Danh sách đã được làm mới.",
        EXPIRY_GROUP_CHANGED:
          "Lô hàng hoặc HSD vừa được cập nhật bởi người khác. Danh sách đã được làm mới.",
        INVALID_LOT_STOCK:
          "Phát hiện số tồn không hợp lệ trong lô. Hãy kiểm tra dữ liệu kho.",
        INVALID_STOCK_QUANTITY:
          "Số lượng phải hợp lệ và có tối đa 3 chữ số thập phân.",
        EXPIRY_GROUP_ALREADY_EXISTS:
          "Sản phẩm đã có lô với ngày HSD này.",
        EXPIRY_GROUP_NOT_FOUND:
          "HSD này đã được thay đổi hoặc gỡ bởi người dùng khác. Danh sách đã được làm mới.",
        ITEM_NOT_FOUND:
          "Không tìm thấy sản phẩm. Vui lòng tải lại danh sách.",
        EXPIRY_STOCK_CONFIRMATION_REQUIRED:
          "Cần xác nhận hủy toàn bộ hàng còn tồn theo HSD này.",
        STOCK_BALANCE_LIMIT_EXCEEDED:
          "Tổng tồn kho vượt giới hạn cho phép.",
      };
      return (
        messages[error.error.statusMessage] ??
        error.error.statusMessage
      );
    }
    return "Không thể thực hiện thao tác với HSD.";
  }
}
