CREATE TYPE "BookingPaymentMethod" AS ENUM ('ROOM', 'CASH');
CREATE TYPE "BookingStatus" AS ENUM ('BOOKED', 'COMPLETED', 'CANCELLED');

CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "roomNumber" TEXT NOT NULL,
    "customerName" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "guestCount" INTEGER NOT NULL,
    "note" TEXT,
    "paymentMethod" "BookingPaymentMethod" NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'BOOKED',
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BookingSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "reminderMinutes" INTEGER NOT NULL DEFAULT 15,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingSettings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Booking_scheduledAt_status_idx" ON "Booking"("scheduledAt", "status");
CREATE INDEX "Booking_createdById_scheduledAt_idx" ON "Booking"("createdById", "scheduledAt");
