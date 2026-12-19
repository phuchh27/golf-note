import { prisma } from "../../core/database/prisma.client";
import {
  sendBookingPush,
  sendBookingReminderPush,
} from "../notifications/push-notification.service";

type BookingPaymentMethod = "ROOM" | "CASH";

interface CreateBookingInput {
  roomNumber?: string;
  customerName?: string;
  scheduledAt?: string;
  guestCount?: number;
  note?: string;
  paymentMethod?: string;
}

function getVietnamDayRange(date: string): { start: Date; end: Date } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("BOOKING_DATE_INVALID");
  }
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  const start = new Date(`${date}T00:00:00.000+07:00`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    throw new Error("BOOKING_DATE_INVALID");
  }
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export class BookingService {
  async listBookings(options: {
    userId: string;
    isAdmin: boolean;
    date?: string;
  }) {
    const dateRange = options.date ? getVietnamDayRange(options.date) : null;
    return prisma.booking.findMany({
      where: {
        ...(!options.isAdmin ? { createdById: options.userId } : {}),
        ...(dateRange
          ? {
              scheduledAt: {
                gte: dateRange.start,
                lt: dateRange.end,
              },
            }
          : {}),
      },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
      take: options.isAdmin ? 500 : 100,
    });
  }

  async createBooking(input: CreateBookingInput, user: { id: string; fullName: string }) {
    const roomNumber = input.roomNumber?.trim();
    if (!roomNumber || roomNumber.length > 32) {
      throw new Error("BOOKING_ROOM_REQUIRED");
    }

    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      throw new Error("BOOKING_TIME_INVALID");
    }
    if (scheduledAt.getTime() <= Date.now()) {
      throw new Error("BOOKING_TIME_MUST_BE_FUTURE");
    }

    if (
      !Number.isInteger(input.guestCount) ||
      !input.guestCount ||
      input.guestCount < 1 ||
      input.guestCount > 100
    ) {
      throw new Error("BOOKING_GUEST_COUNT_INVALID");
    }

    const paymentMethod = input.paymentMethod?.toUpperCase();
    if (paymentMethod !== "ROOM" && paymentMethod !== "CASH") {
      throw new Error("BOOKING_PAYMENT_METHOD_INVALID");
    }

    const customerName = input.customerName?.trim();
    const note = input.note?.trim();
    if (customerName && customerName.length > 120) {
      throw new Error("BOOKING_CUSTOMER_NAME_TOO_LONG");
    }
    if (note && note.length > 1000) {
      throw new Error("BOOKING_NOTE_TOO_LONG");
    }

    const booking = await prisma.booking.create({
      data: {
        roomNumber,
        customerName: customerName || null,
        scheduledAt,
        guestCount: input.guestCount,
        note: note || null,
        paymentMethod: paymentMethod as BookingPaymentMethod,
        createdById: user.id,
        createdByName: user.fullName,
      },
    });

    try {
      await sendBookingPush(booking);
    } catch (error) {
      console.error("[BookingService] Failed to send new-booking push", error);
    }
    return booking;
  }

  async getTodaySummary() {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const { start, end } = getVietnamDayRange(today);
    const now = new Date();
    const [todayBookings, upcomingBookings, nextBookings] = await Promise.all([
      prisma.booking.count({
        where: {
          scheduledAt: { gte: start, lt: end },
          status: "BOOKED",
        },
      }),
      prisma.booking.count({
        where: {
          scheduledAt: { gte: now, lt: end },
          status: "BOOKED",
        },
      }),
      prisma.booking.findMany({
        where: {
          scheduledAt: { gte: now, lt: end },
          status: "BOOKED",
        },
        select: {
          id: true,
          roomNumber: true,
          customerName: true,
          scheduledAt: true,
          guestCount: true,
        },
        orderBy: { scheduledAt: "asc" },
        take: 3,
      }),
    ]);
    return { todayBookings, upcomingBookings, nextBookings };
  }

  async deleteBooking(id: string) {
    const result = await prisma.booking.deleteMany({ where: { id } });
    if (result.count === 0) throw new Error("BOOKING_NOT_FOUND");
    return { deletedCount: result.count };
  }

  async deleteBookingsByDate(date: string) {
    const { start, end } = getVietnamDayRange(date);
    const result = await prisma.booking.deleteMany({
      where: { scheduledAt: { gte: start, lt: end } },
    });
    return { deletedCount: result.count };
  }

  async getSettings() {
    return prisma.bookingSettings.upsert({
      where: { id: "default" },
      create: { id: "default", reminderMinutes: 15 },
      update: {},
    });
  }

  async updateSettings(reminderMinutes: unknown) {
    if (
      typeof reminderMinutes !== "number" ||
      !Number.isInteger(reminderMinutes) ||
      reminderMinutes < 0 ||
      reminderMinutes > 1440
    ) {
      throw new Error("BOOKING_REMINDER_MINUTES_INVALID");
    }
    return prisma.bookingSettings.upsert({
      where: { id: "default" },
      create: { id: "default", reminderMinutes },
      update: { reminderMinutes },
    });
  }

  async sendUpcomingReminders(now = new Date()) {
    const settings = await this.getSettings();
    if (settings.reminderMinutes === 0) return { sentCount: 0 };

    const bookings = await prisma.booking.findMany({
      where: {
        status: "BOOKED",
        reminderSentAt: null,
        scheduledAt: {
          gt: now,
          lte: new Date(now.getTime() + settings.reminderMinutes * 60_000),
        },
      },
      orderBy: { scheduledAt: "asc" },
      take: 500,
    });

    let sentCount = 0;
    for (const booking of bookings) {
      const claimed = await prisma.booking.updateMany({
        where: { id: booking.id, reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (!claimed.count) continue;

      try {
        const sent = await sendBookingReminderPush(booking);
        if (!sent) {
          await prisma.booking.updateMany({
            where: { id: booking.id, reminderSentAt: now },
            data: { reminderSentAt: null },
          });
          continue;
        }
        sentCount += 1;
      } catch (error) {
        await prisma.booking.updateMany({
          where: { id: booking.id, reminderSentAt: now },
          data: { reminderSentAt: null },
        });
        console.error(
          `[BookingService] Failed to send reminder for booking ${booking.id}`,
          error,
        );
      }
    }
    return { sentCount };
  }
}
