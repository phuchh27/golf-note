import { defineEventHandler } from "h3";

import { requireBookingUser } from "../../../modules/bookings/booking.http";
import { BookingService } from "../../../modules/bookings/booking.service";

const bookings = new BookingService();

export default defineEventHandler(async (event) => {
  await requireBookingUser(event);
  return { success: true, data: await bookings.getTodaySummary() };
});
