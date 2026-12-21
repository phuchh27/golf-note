import { isPlatformBrowser } from "@angular/common";
import {
  Component,
  computed,
  inject,
  OnInit,
  PLATFORM_ID,
  signal,
} from "@angular/core";
import { HttpClient } from "@angular/common/http";

import {
  NavigationEnd,
  NavigationStart,
  Router,
  RouterOutlet,
} from "@angular/router";

import { filter } from "rxjs/operators";
import { firstValueFrom } from "rxjs";

import { AuthService } from "./core/auth/auth.service";

import { LoadingComponent } from "./core/ui/loading/loading.component";
import { ToastContainerComponent } from "./core/ui/toast-container.component";
import { AppNavigationComponent } from "./core/ui/navigation/app-navigation.component";
@Component({
  selector: "app-root",

  standalone: true,

  imports: [
    RouterOutlet,
    LoadingComponent,
    ToastContainerComponent,
    AppNavigationComponent,
  ],

  template: `
    <app-toast-container />
    @if (
      !authService.isInitialized() &&
      !isHomeRoute() &&
      !isLoginRoute()
    ) {
      <app-loading />
    } @else {
      <router-outlet />
    }
    @if (
      authService.isInitialized() &&
      authService.isAuthenticated() &&
      !isLoginRoute()
    ) {
      <app-navigation />
    }
  `,
})
export class App implements OnInit {
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly authService = inject(AuthService);

  private readonly currentUrl = signal(this.router.url);

  protected readonly isLoginRoute = computed(() =>
    this.currentUrl().startsWith("/login"),
  );

  protected readonly isHomeRoute = computed(() => {
    const path = this.currentUrl().split(/[?#]/, 1)[0];
    return path === "" || path === "/";
  });

  constructor() {
    this.router.events
      .pipe(
        filter(
          (event): event is NavigationStart | NavigationEnd =>
            event instanceof NavigationStart || event instanceof NavigationEnd,
        ),
      )
      .subscribe((event) =>
        this.currentUrl.set(
          event instanceof NavigationStart ? event.url : this.router.url,
        ),
      );
  }

  /**
   * Restore the browser session after the app shell can render.
   */
  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    void this.initializeClient();
  }

  private async initializeClient(): Promise<void> {
    await this.authService.initialize();
    await this.syncPushSubscription();
  }

  private async syncPushSubscription(): Promise<void> {
    if (
      !this.authService.isAuthenticated() ||
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      return;
    }

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return;

      const body = subscription.toJSON();
      if (!body.endpoint || !body.keys?.["p256dh"] || !body.keys["auth"]) return;

      await firstValueFrom(
        this.http.post("/api/v1/notifications/push/subscription", {
          endpoint: body.endpoint,
          keys: {
            p256dh: body.keys["p256dh"],
            auth: body.keys["auth"],
          },
        }),
      );
    } catch (error) {
      console.error("[App] Failed to synchronize push subscription", error);
    }
  }
}
