import { defineEventHandler, getQuery, readBody } from "h3";

import {
  bookingHttpError,
  requireBookingUser,
} from "../../modules/bookings/booking.http";
import { BookingService } from "../../modules/bookings/booking.service";

const bookings = new BookingService();

export default defineEventHandler(async (event) => {
  const user = await requireBookingUser(event);
  const hasAdminRole = user.roleAssignments.some(
    (assignment) =>
      assignment.isActive &&
      ["ADMIN", "SUPER_ADMIN"].includes(assignment.role.code),
  );
  try {
    if (event.method === "GET") {
      const query = getQuery(event);
      return {
        success: true,
        data: await bookings.listBookings({
          userId: user.id,
          isAdmin: hasAdminRole && query["scope"] === "all",
          date: typeof query["date"] === "string" ? query["date"] : undefined,
        }),
      };
    }

    if (event.method === "POST") {
      const data = await bookings.createBooking(await readBody(event), {
        id: user.id,
        fullName: user.fullName,
      });
      return { success: true, data };
    }

    throw Object.assign(new Error("Method not allowed"), { statusCode: 405 });
  } catch (error) {
    throw bookingHttpError(error);
  }
});
