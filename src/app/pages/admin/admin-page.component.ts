import { Component } from "@angular/core";
import { RouterLink } from "@angular/router";

import { IconComponent } from "../../core/ui/icon/icon.component";

@Component({
  selector: "app-admin-page",
  standalone: true,
  imports: [RouterLink, IconComponent],
  templateUrl: "./admin-page.component.html",
})
export default class AdminPage {}
