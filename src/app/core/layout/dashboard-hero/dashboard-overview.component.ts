import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { DatePipe } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Router } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { LanguageService } from "../../i18n/language.service";
import { IconComponent } from "../../ui/icon/icon.component";

interface PendingTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  area?: string | null;
  dueAt?: string | null;
}

interface PendingTaskSummary {
  count: number;
  tasks: PendingTask[];
}

interface BookingSummary {
  todayBookings: number;
  upcomingBookings: number;
  nextBookings: Array<{
    id: string;
    roomNumber: string;
    customerName: string | null;
    scheduledAt: string;
    guestCount: number;
  }>;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
}

@Component({
  selector: "app-dashboard-overview",
  standalone: true,
  imports: [DatePipe, IconComponent],
  templateUrl: "./dashboard-overview.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardOverviewComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly languageService = inject(LanguageService);
  readonly todayBookings = signal(0);

  readonly upcomingBookings = signal(0);
  readonly nextBookingPreview = signal<BookingSummary["nextBookings"]>([]);

  readonly pendingTasks = signal(0);
  readonly pendingTaskPreview = signal<PendingTask[]>([]);

  ngOnInit(): void {
    void this.loadPendingTasks();
    void this.loadBookingSummary();
  }

  async loadBookingSummary(): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get<ApiResponse<BookingSummary>>(
          "/api/v1/bookings/summary",
          { withCredentials: true },
        ),
      );
      this.todayBookings.set(response.data.todayBookings);
      this.upcomingBookings.set(response.data.upcomingBookings);
      this.nextBookingPreview.set(response.data.nextBookings);
    } catch (error) {
      console.error("[DashboardOverview] Failed to load booking summary", error);
    }
  }

  async loadPendingTasks(): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get<ApiResponse<PendingTaskSummary>>(
          "/api/v1/handover/summary",
          { withCredentials: true },
        ),
      );
      this.pendingTasks.set(response.data.count);
      this.pendingTaskPreview.set(response.data.tasks);
    } catch (error) {
      console.error("[DashboardOverview] Failed to load handover summary", error);
    }
  }

  openTask(taskId: string): void {
    void this.router.navigate(["/handover", taskId]);
  }

  openTasks(): void {
    void this.router.navigateByUrl("/handover");
  }

  openBookings(): void {
    void this.router.navigateByUrl("/booking");
  }
}
