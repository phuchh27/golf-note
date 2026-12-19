import { defineEventHandler, getRouterParam } from "h3";

import {
  bookingHttpError,
  requireBookingAdmin,
} from "../../../modules/bookings/booking.http";
import { BookingService } from "../../../modules/bookings/booking.service";

const bookings = new BookingService();

export default defineEventHandler(async (event) => {
  await requireBookingAdmin(event);
  try {
    const id = getRouterParam(event, "id");
    if (!id) throw new Error("BOOKING_NOT_FOUND");
    return {
      success: true,
      data: await bookings.deleteBooking(id),
    };
  } catch (error) {
    throw bookingHttpError(error);
  }
});
