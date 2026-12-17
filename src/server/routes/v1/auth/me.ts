import {
  createError,
  defineEventHandler,
  getCookie,
  getHeader,
  setCookie,
} from 'h3';

import { SessionService } from '../../../modules/identity';

const sessionService = new SessionService();

export default defineEventHandler(async (event) => {
  const token = getCookie(
    event,
    'golf_note_session',
  );

  if (!token) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
    });
  }

  const trustedSession = await sessionService.trustCurrentSessionDevice(
    token,
    getCookie(event, 'golf_note_device'),
    getHeader(event, 'user-agent'),
  );

  if (!trustedSession) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Session expired or invalid',
    });
  }

  if (trustedSession.deviceToken) {
    setCookie(event, 'golf_note_device', trustedSession.deviceToken, {
      httpOnly: true,
      secure: process.env['NODE_ENV'] === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 60 * 60,
    });
  }

  const user = trustedSession.user;
  return {
    success: true,

    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,

      roles: user.roleAssignments
        .filter((assignment) => assignment.isActive)
        .map((assignment) => assignment.role.code),

      permissions: user.permissionGrants
        .filter((grant) => grant.isActive)
        .map((grant) => grant.permission.code),
    },
  };
});