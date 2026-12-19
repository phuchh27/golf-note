import { defineEventHandler, getQuery } from "h3";

import {
  bookingHttpError,
  requireBookingAdmin,
} from "../../../modules/bookings/booking.http";
import { BookingService } from "../../../modules/bookings/booking.service";

const bookings = new BookingService();

export default defineEventHandler(async (event) => {
  await requireBookingAdmin(event);
  try {
    const date = getQuery(event)["date"];
    if (typeof date !== "string") throw new Error("BOOKING_DATE_INVALID");
    return {
      success: true,
      data: await bookings.deleteBookingsByDate(date),
    };
  } catch (error) {
    throw bookingHttpError(error);
  }
});
