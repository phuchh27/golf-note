import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, sendBookingPush, sendBookingReminderPush } = vi.hoisted(
  () => ({
    prismaMock: {
      booking: {
        create: vi.fn(),
        findMany: vi.fn(),
        updateMany: vi.fn(),
        deleteMany: vi.fn(),
      },
      bookingSettings: { upsert: vi.fn() },
    },
    sendBookingPush: vi.fn(),
    sendBookingReminderPush: vi.fn(),
  }),
);

vi.mock("../core/database/prisma.client", () => ({ prisma: prismaMock }));
vi.mock("../modules/notifications/push-notification.service", () => ({
  sendBookingPush,
  sendBookingReminderPush,
}));

import { BookingService } from "../modules/bookings/booking.service";

describe("BookingService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects invalid booking details before writing", async () => {
    const service = new BookingService();
    await expect(
      service.createBooking(
        {
          roomNumber: "  ",
          scheduledAt: new Date(Date.now() + 60_000).toISOString(),
          guestCount: 1,
          paymentMethod: "ROOM",
        },
        { id: "user-1", fullName: "Staff" },
      ),
    ).rejects.toThrow("BOOKING_ROOM_REQUIRED");
    expect(prismaMock.booking.create).not.toHaveBeenCalled();
  });

  it("creates a valid booking and sends a push", async () => {
    const scheduledAt = new Date(Date.now() + 60_000);
    const booking = {
      id: "booking-1",
      roomNumber: "208",
      customerName: "Guest",
      scheduledAt,
      guestCount: 3,
      note: null,
      paymentMethod: "ROOM",
      createdById: "user-1",
      createdByName: "Staff",
    };
    prismaMock.booking.create.mockResolvedValue(booking);

    await expect(
      new BookingService().createBooking(
        {
          roomNumber: " 208 ",
          customerName: " Guest ",
          scheduledAt: scheduledAt.toISOString(),
          guestCount: 3,
          paymentMethod: "room",
        },
        { id: "user-1", fullName: "Staff" },
      ),
    ).resolves.toBe(booking);
    expect(prismaMock.booking.create).toHaveBeenCalledWith({
      data: {
        roomNumber: "208",
        customerName: "Guest",
        scheduledAt,
        guestCount: 3,
        note: null,
        paymentMethod: "ROOM",
        createdById: "user-1",
        createdByName: "Staff",
      },
    });
    expect(sendBookingPush).toHaveBeenCalledWith(booking);
  });

  it("deletes only bookings scheduled on the selected Vietnam date", async () => {
    prismaMock.booking.deleteMany.mockResolvedValue({ count: 2 });
    const result = await new BookingService().deleteBookingsByDate("2026-12-19");

    expect(result).toEqual({ deletedCount: 2 });
    expect(prismaMock.booking.deleteMany).toHaveBeenCalledWith({
      where: {
        scheduledAt: {
          gte: new Date("2026-12-18T17:00:00.000Z"),
          lt: new Date("2026-12-19T17:00:00.000Z"),
        },
      },
    });
  });

  it("sends reminders only for upcoming bookings within the configured window", async () => {
    const now = new Date("2026-12-19T03:00:00.000Z");
    const booking = {
      id: "booking-1",
      roomNumber: "208",
      scheduledAt: new Date("2026-12-19T03:10:00.000Z"),
      createdById: "user-1",
    };
    prismaMock.bookingSettings.upsert.mockResolvedValue({
      reminderMinutes: 15,
    });
    prismaMock.booking.findMany.mockResolvedValue([booking]);
    prismaMock.booking.updateMany.mockResolvedValue({ count: 1 });
    sendBookingReminderPush.mockResolvedValue(true);

    await expect(
      new BookingService().sendUpcomingReminders(now),
    ).resolves.toEqual({ sentCount: 1 });
    expect(prismaMock.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "BOOKED",
          reminderSentAt: null,
          scheduledAt: {
            gt: now,
            lte: new Date("2026-12-19T03:15:00.000Z"),
          },
        },
      }),
    );
    expect(sendBookingReminderPush).toHaveBeenCalledWith(booking);
  });

  it("does not mark a reminder sent when push is not configured", async () => {
    const now = new Date("2026-12-19T03:00:00.000Z");
    prismaMock.bookingSettings.upsert.mockResolvedValue({
      reminderMinutes: 15,
    });
    prismaMock.booking.findMany.mockResolvedValue([
      {
        id: "booking-1",
        roomNumber: "208",
        scheduledAt: new Date("2026-12-19T03:10:00.000Z"),
        createdById: "user-1",
      },
    ]);
    prismaMock.booking.updateMany.mockResolvedValue({ count: 1 });
    sendBookingReminderPush.mockResolvedValue(false);

    await expect(
      new BookingService().sendUpcomingReminders(now),
    ).resolves.toEqual({ sentCount: 0 });
    expect(prismaMock.booking.updateMany).toHaveBeenLastCalledWith({
      where: { id: "booking-1", reminderSentAt: now },
      data: { reminderSentAt: null },
    });
  });
});
