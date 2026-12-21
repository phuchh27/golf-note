import { DatePipe } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { AuthService } from "../../core/auth/auth.service";
import { IconComponent } from "../../core/ui/icon/icon.component";
import { ToastService } from "../../core/ui/toast.service";

interface ManagedRole {
  code: string;
  name: string;
}

interface ManagedDevice {
  id: string;
  label: string;
  status: "PENDING" | "APPROVED" | "REVOKED";
  createdAt: string;
  lastSeenAt: string;
  approvedAt: string | null;
}

interface ManagedUser {
  id: string;
  username: string;
  fullName: string;
  status: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  createdAt: string;
  roles: ManagedRole[];
  activeSessionCount: number;
  lastLoginAt: string | null;
  trustedDevices: ManagedDevice[];
}

@Component({
  selector: "app-user-manager-page",
  standalone: true,
  imports: [DatePipe, FormsModule, ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: "./user-manager.page.html",
})
export default class UserManagerPage {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);

  readonly users = signal<ManagedUser[]>([]);
  readonly roles = signal<ManagedRole[]>([]);
  readonly actorId = signal("");
  readonly search = signal("");
  readonly statusFilter = signal("ALL");
  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly activeSessionCount = computed(() =>
    this.users().reduce((count, user) => count + user.activeSessionCount, 0),
  );
  readonly pendingDeviceCount = computed(() =>
    this.users().reduce(
      (count, user) =>
        count +
        user.trustedDevices.filter((device) => device.status === "PENDING")
          .length,
      0,
    ),
  );
  readonly roleDrafts = signal<Record<string, string[]>>({});
  readonly passwordDrafts = signal<Record<string, string>>({});
  readonly canGrantSuperAdmin = computed(() =>
    this.auth.hasRole("SUPER_ADMIN"),
  );
  readonly visibleUsers = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.users().filter((user) => {
      const matchesStatus =
        this.statusFilter() === "ALL" || user.status === this.statusFilter();
      const matchesQuery =
        !query ||
        user.username.toLowerCase().includes(query) ||
        user.fullName.toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });
  });

  readonly createForm = this.fb.group({
    username: ["", [Validators.required, Validators.minLength(3)]],
    fullName: ["", [Validators.required, Validators.minLength(2)]],
    password: ["", [Validators.required, Validators.minLength(8)]],
    role: ["USER", Validators.required],
  });

  constructor() {
    void this.loadUsers();
  }

  async loadUsers(): Promise<void> {
    this.loading.set(true);
    try {
      const result = await firstValueFrom(
        this.http.get<{
          success: boolean;
          users: ManagedUser[];
          roles: ManagedRole[];
          actorId: string;
        }>("/api/v1/admin/users"),
      );
      this.users.set(result.users);
      this.roles.set(result.roles);
      this.actorId.set(result.actorId);
      this.roleDrafts.set(
        Object.fromEntries(
          result.users.map((user) => [user.id, user.roles.map((role) => role.code)]),
        ),
      );
    } catch (error) {
      console.error("[UserManagerPage] Failed to load users", error);
      this.toast.error("Không thể tải danh sách người dùng.");
    } finally {
      this.loading.set(false);
    }
  }

  async createUser(): Promise<void> {
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.post("/api/v1/admin/users", this.createForm.getRawValue()),
      );
      this.toast.success("Tạo người dùng thành công.");
      this.createForm.reset({
        username: "",
        fullName: "",
        password: "",
        role: "USER",
      });
      await this.loadUsers();
    } catch (error) {
      console.error("[UserManagerPage] Failed to create user", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  setPassword(userId: string, value: string): void {
    this.passwordDrafts.update((drafts) => ({ ...drafts, [userId]: value }));
  }

  toggleRole(userId: string, roleCode: string): void {
    this.roleDrafts.update((drafts) => {
      const current = drafts[userId] ?? [];
      const next = current.includes(roleCode)
        ? current.filter((role) => role !== roleCode)
        : [...current, roleCode];
      return { ...drafts, [userId]: next };
    });
  }

  async saveRoles(user: ManagedUser): Promise<void> {
    const roles = this.roleDrafts()[user.id] ?? [];
    if (!roles.length) {
      this.toast.error("Người dùng phải có ít nhất một vai trò.");
      return;
    }
    await this.updateUser(user.id, { roles }, "Đã cập nhật vai trò.");
  }

  async changeStatus(user: ManagedUser, status: string): Promise<void> {
    if (status === user.status) return;
    await this.updateUser(
      user.id,
      { status },
      status === "ACTIVE"
        ? "Đã cho phép tài khoản đăng nhập."
        : "Đã khóa tài khoản và đăng xuất các phiên hiện tại.",
    );
  }

  async logoutUser(user: ManagedUser): Promise<void> {
    if (!window.confirm(`Đăng xuất tất cả thiết bị của ${user.username}?`)) return;
    this.busy.set(true);
    try {
      const result = await firstValueFrom(
        this.http.post<{ loggedOutSessions: number }>(
          `/api/v1/admin/users/${encodeURIComponent(user.id)}/logout`,
          {},
        ),
      );
      this.toast.success(`Đã đăng xuất ${result.loggedOutSessions} phiên.`);
      await this.loadUsers();
    } catch (error) {
      console.error("[UserManagerPage] Failed to log out user", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  async resetPassword(user: ManagedUser): Promise<void> {
    const password = this.passwordDrafts()[user.id] ?? "";
    if (password.length < 8) {
      this.toast.error("Mật khẩu mới cần ít nhất 8 ký tự.");
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.post(
          `/api/v1/admin/users/${encodeURIComponent(user.id)}/password`,
          { password },
        ),
      );
      this.setPassword(user.id, "");
      this.toast.success("Đã đổi mật khẩu và đăng xuất các phiên của user.");
      await this.loadUsers();
    } catch (error) {
      console.error("[UserManagerPage] Failed to reset password", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  async updateDevice(
    user: ManagedUser,
    device: ManagedDevice,
    action: "approve" | "revoke",
  ): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.patch(
          `/api/v1/admin/users/${encodeURIComponent(user.id)}/devices/${encodeURIComponent(device.id)}`,
          { action },
        ),
      );
      this.toast.success(
        action === "approve" ? "Đã duyệt thiết bị." : "Đã thu hồi thiết bị.",
      );
      await this.loadUsers();
    } catch (error) {
      console.error("[UserManagerPage] Failed to update device", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  async deleteDevice(user: ManagedUser, device: ManagedDevice): Promise<void> {
    const confirmed = window.confirm(
      `Xóa thiết bị "${device.label}" của ${user.username}? Các phiên đăng nhập gắn với thiết bị này sẽ bị đăng xuất; lần đăng nhập sau cần được admin duyệt lại.`,
    );
    if (!confirmed) return;

    this.busy.set(true);
    try {
      const result = await firstValueFrom(
        this.http.delete<{ deletedSessions: number }>(
          `/api/v1/admin/users/${encodeURIComponent(user.id)}/devices/${encodeURIComponent(device.id)}`,
        ),
      );
      this.toast.success(
        `Đã xóa thiết bị và đăng xuất ${result.deletedSessions} phiên.`,
      );
      await this.loadUsers();
    } catch (error) {
      console.error("[UserManagerPage] Failed to delete device", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  roleDraftChanged(user: ManagedUser): boolean {
    const current = user.roles.map((role) => role.code).sort().join(",");
    const draft = [...(this.roleDrafts()[user.id] ?? [])].sort().join(",");
    return current !== draft;
  }

  private async updateUser(
    userId: string,
    body: { roles?: string[]; status?: string },
    successMessage: string,
  ): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.patch(`/api/v1/admin/users/${encodeURIComponent(userId)}`, body),
      );
      this.toast.success(successMessage);
      await this.loadUsers();
    } catch (error) {
      console.error("[UserManagerPage] Failed to update user", error);
      this.toast.error(this.errorMessage(error));
    } finally {
      this.busy.set(false);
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
    return "Không thể hoàn tất thao tác.";
  }
}
