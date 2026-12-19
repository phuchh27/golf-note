import { defineEventHandler, readBody } from "h3";

import {
  bookingHttpError,
  requireBookingAdmin,
} from "../../../modules/bookings/booking.http";
import { BookingService } from "../../../modules/bookings/booking.service";

const bookings = new BookingService();

export default defineEventHandler(async (event) => {
  await requireBookingAdmin(event);
  try {
    if (event.method === "GET") {
      return { success: true, data: await bookings.getSettings() };
    }
    if (event.method === "PATCH") {
      const body = await readBody<{ reminderMinutes?: unknown }>(event);
      return {
        success: true,
        data: await bookings.updateSettings(body?.reminderMinutes),
      };
    }
    throw Object.assign(new Error("Method not allowed"), { statusCode: 405 });
  } catch (error) {
    throw bookingHttpError(error);
  }
});
