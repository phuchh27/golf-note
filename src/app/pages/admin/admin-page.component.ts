import { DecimalPipe } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, inject, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { AuthService } from "../../core/auth/auth.service";
import { IconComponent } from "../../core/ui/icon/icon.component";
import { ToastService } from "../../core/ui/toast.service";

interface AdminDashboardMetrics {
  totalUsers: number;
  activeUsers: number;
  activeSessions: number;
  pendingDevices: number;
  activeItems: number;
  lowStockItems: number;
  salesTodayCount: number;
  salesTodayAmount: number;
  bookingsTodayCount: number;
  expiredLots: number;
  expiringLots: number;
}

@Component({
  selector: "app-admin-page",
  standalone: true,
  imports: [DecimalPipe, RouterLink, IconComponent],
  templateUrl: "./admin-page.component.html",
})
export default class AdminPage {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly auth = inject(AuthService);
  readonly metrics = signal<AdminDashboardMetrics | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal(false);

  constructor() {
    void this.loadMetrics();
  }

  async loadMetrics(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);
    try {
      const response = await firstValueFrom(
        this.http.get<{
          success: boolean;
          data: AdminDashboardMetrics;
        }>("/api/v1/admin/dashboard"),
      );
      this.metrics.set(response.data);
    } catch (error) {
      console.error("[AdminPage] Failed to load dashboard metrics", error);
      this.loadError.set(true);
      this.toast.error("Không thể tải số liệu quản trị.");
    } finally {
      this.loading.set(false);
    }
  }
}
