import { Component } from "@angular/core";

import { DashboardHeaderComponent } from "../../core/layout/dashboard-header/dashboard-header.component";
import { DashboardOverviewComponent } from "../../core/layout/dashboard-hero/dashboard-overview.component";
@Component({
  selector: "app-dashboard-page",
  standalone: true,
  imports: [
    DashboardHeaderComponent,
    DashboardOverviewComponent,
  ],
  template: `
    <main
      class="
        mx-auto
        flex
        min-h-dvh
        max-w-7xl
        flex-col
        gap-3
        px-2
        py-3
        pb-[calc(6rem+env(safe-area-inset-bottom))]
        md:min-h-screen
        md:pb-6
        md:gap-8
        md:px-5
        md:py-6
        lg:px-8
      "
    >
      <app-dashboard-header />


      <app-dashboard-overview class="flex min-h-0 flex-1" />
    </main>
  `,
})
export default class DashboardPage {}