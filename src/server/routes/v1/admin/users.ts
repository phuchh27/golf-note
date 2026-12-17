import { defineEventHandler } from "h3";

import { UserManagementService } from "../../../modules/admin/user-management.service";
import {
  requireUserManager,
  userManagerHttpError,
} from "../../../modules/admin/admin-auth";
import { IdentityService, SessionService } from "../../../modules/identity";

import { createCreateUserHandler } from "./create-user.handler";

const identityService = new IdentityService();
const sessionService = new SessionService();
const userManagement = new UserManagementService();
const createUserHandler = createCreateUserHandler(identityService, sessionService);

export default defineEventHandler(async (event) => {
  if (event.method !== "GET") return createUserHandler(event);
  const actor = await requireUserManager(event);
  try {
    return { success: true, ...(await userManagement.listUsers()), actorId: actor.id };
  } catch (error) {
    throw userManagerHttpError(error);
  }
});
