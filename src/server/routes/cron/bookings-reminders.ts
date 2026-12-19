import { createError, defineEventHandler, getHeader } from "h3";

import { BookingService } from "../../modules/bookings/booking.service";

const bookings = new BookingService();

export default defineEventHandler(async (event) => {
  const secret = process.env["CRON_SECRET"];
  if (!secret) {
    throw createError({
      statusCode: 503,
      statusMessage: "Booking reminder cron is not configured",
    });
  }
  if (getHeader(event, "authorization") !== `Bearer ${secret}`) {
    throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  }
  return { success: true, data: await bookings.sendUpcomingReminders() };
});
