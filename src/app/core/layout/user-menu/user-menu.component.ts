import { HttpClient } from "@angular/common/http";
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  inject,
  signal,
} from "@angular/core";

import { Router } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { AuthService } from "../../auth/auth.service";
import { LanguageService } from "../../i18n/language.service";
import { IconComponent } from "../../ui/icon/icon.component";

@Component({
  selector: "app-user-menu",
  standalone: true,
  imports: [IconComponent],
  templateUrl: "./user-menu.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserMenuComponent {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  readonly languageService = inject(LanguageService);

  readonly isOpen = signal(false);
  readonly notificationsOpen = signal(false);
  readonly pushEnabled = signal(false);
  readonly pushSupported = signal(true);
  readonly pushConfigured = signal(true);
  readonly pushBusy = signal(false);
  readonly pushMessage = signal("");

  readonly currentUser = this.authService.currentUser;

  toggle(): void {
    this.isOpen.update((v) => !v);
  }

  close(): void {
    this.isOpen.set(false);
  }

  async logout(): Promise<void> {
    this.close();

    await this.authService.logout();
    await this.router.navigateByUrl("/login");
  }

  @HostListener("document:click")
  clickOutside() {
    this.close();
  }

  @HostListener("document:keydown.escape")
  closeOnEscape(): void {
    this.close();
  }

  stop(event: Event) {
    event.stopPropagation();
  }

  toggleLanguage(): void {
    this.languageService.toggleLanguage();
  }

  async toggleNotifications(): Promise<void> {
    this.notificationsOpen.update((open) => !open);
    if (this.notificationsOpen()) await this.refreshPushStatus();
  }

  async refreshPushStatus(): Promise<void> {
    this.pushMessage.set("");
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      this.pushSupported.set(false);
      return;
    }

    this.pushSupported.set(true);
    try {
      const config = await firstValueFrom(
        this.http.get<{ enabled: boolean }>("/api/v1/notifications/push/public-key"),
      );
      this.pushConfigured.set(config.enabled);
      const registration = await navigator.serviceWorker.ready;
      this.pushEnabled.set(Boolean(await registration.pushManager.getSubscription()));
    } catch (error) {
      console.error("[UserMenuComponent] Failed to load push status", error);
      this.pushMessage.set(
        this.languageService.dictionary().common.notificationFailed,
      );
    }
  }

  async togglePushNotifications(): Promise<void> {
    if (this.pushEnabled()) {
      await this.disablePushNotifications();
      return;
    }
    await this.enablePushNotifications();
  }

  private async enablePushNotifications(): Promise<void> {
    this.pushBusy.set(true);
    this.pushMessage.set("");
    try {
      const config = await firstValueFrom(
        this.http.get<{ enabled: boolean; publicKey: string | null }>(
          "/api/v1/notifications/push/public-key",
        ),
      );
      this.pushConfigured.set(config.enabled);
      if (!config.enabled || !config.publicKey) {
        this.pushMessage.set(
          this.languageService.dictionary().common.notificationSetupMissing,
        );
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        this.pushMessage.set(
          this.languageService.dictionary().common.notificationPermissionDenied,
        );
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: this.decodeVapidKey(config.publicKey),
        }));
      const body = subscription.toJSON();
      if (
        !body.endpoint ||
        !body.keys?.["p256dh"] ||
        !body.keys["auth"]
      ) {
        throw new Error("Browser returned an incomplete push subscription.");
      }
      await firstValueFrom(
        this.http.post("/api/v1/notifications/push/subscription", {
          endpoint: body.endpoint,
          keys: {
            p256dh: body.keys["p256dh"],
            auth: body.keys["auth"],
          },
        }),
      );
      this.pushEnabled.set(true);
    } catch (error) {
      console.error("[UserMenuComponent] Failed to enable push", error);
      this.pushMessage.set(
        this.languageService.dictionary().common.notificationFailed,
      );
    } finally {
      this.pushBusy.set(false);
    }
  }

  private async disablePushNotifications(): Promise<void> {
    this.pushBusy.set(true);
    this.pushMessage.set("");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await firstValueFrom(
          this.http.request(
            "DELETE",
            "/api/v1/notifications/push/subscription",
            { body: { endpoint: subscription.endpoint } },
          ),
        );
        await subscription.unsubscribe();
      }
      this.pushEnabled.set(false);
    } catch (error) {
      console.error("[UserMenuComponent] Failed to disable push", error);
      this.pushMessage.set(
        this.languageService.dictionary().common.notificationFailed,
      );
    } finally {
      this.pushBusy.set(false);
    }
  }

  private decodeVapidKey(value: string): ArrayBuffer {
    const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
    const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = window.atob(base64);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return buffer;
  }
}
