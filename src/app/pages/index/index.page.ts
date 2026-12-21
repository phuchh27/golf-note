import { isPlatformBrowser } from "@angular/common";
import { Component, inject, OnInit, PLATFORM_ID } from "@angular/core";
import { Router } from "@angular/router";

import { AuthService } from "../../core/auth/auth.service";
import { LanguageService } from "../../core/i18n/language.service";

import DashboardPage from "../dashboard/dashboard.page";


@Component({
  standalone: true,
  imports: [
    DashboardPage
  ],
  template: `
    @if (!authService.isInitialized()) {
      <main
        class="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-6 px-4 py-5 md:px-8 md:py-8"
        role="status"
        aria-busy="true"
        [attr.aria-label]="languageService.dictionary().common.dashboardLoading"
      >
        <span class="sr-only">{{ languageService.dictionary().common.dashboardLoading }}</span>
        <div class="flex items-center justify-between">
          <div class="h-10 w-40 animate-pulse rounded-xl bg-(--color-background-soft)"></div>
          <div class="h-10 w-10 animate-pulse rounded-full bg-(--color-background-soft)"></div>
        </div>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          @for (card of [1, 2, 3]; track card) {
            <div class="h-36 animate-pulse rounded-3xl bg-(--color-background-soft)"></div>
          }
        </div>
        <div class="h-56 animate-pulse rounded-3xl bg-(--color-background-soft)"></div>
      </main>
    } @else if (authService.isAuthenticated()) {
      <main
        class="
          mx-auto
          flex
          min-h-screen
          w-full
          max-w-7xl
          flex-col
          gap-8
          px-5
          py-6
          lg:px-8
        "
      >
        <app-dashboard-page />
      </main>
    } @else {
      <main class="flex min-h-dvh items-center justify-center px-4">
        <p
          class="text-sm font-medium text-(--color-text-secondary)"
          role="status"
        >
          {{ languageService.dictionary().common.dashboardLoading }}
        </p>
      </main>
    }
  `,
})
export default class IndexPage implements OnInit {
  readonly authService = inject(AuthService);
  readonly languageService = inject(LanguageService);

  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    void this.initializeClient();
  }

  private async initializeClient(): Promise<void> {
    await this.authService.initialize();

    if (!this.authService.isAuthenticated()) {
      await this.router.navigateByUrl("/login");
    }
  }

  async logout(): Promise<void> {
    await this.authService.logout();

    await this.router.navigateByUrl("/login");
  }
}