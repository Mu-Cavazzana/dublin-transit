-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "walk_minutes" INTEGER NOT NULL,
    "trip_id" TEXT NOT NULL,
    "service_date" TEXT NOT NULL,
    "stop_id" TEXT NOT NULL,
    "stop_sequence" INTEGER NOT NULL,
    "stop_name" TEXT NOT NULL,
    "route_name" TEXT NOT NULL,
    "headsign" TEXT,
    "scheduled_arrival" TIMESTAMP(3) NOT NULL,
    "delay_seconds" INTEGER,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_keys" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "public_key" TEXT NOT NULL,
    "private_key" TEXT NOT NULL,

    CONSTRAINT "push_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "alerts_endpoint_idx" ON "alerts"("endpoint");
