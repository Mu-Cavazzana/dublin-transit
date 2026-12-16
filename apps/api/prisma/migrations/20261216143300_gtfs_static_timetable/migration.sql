-- CreateEnum
CREATE TYPE "GtfsImportStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "agencies" (
    "agency_id" TEXT NOT NULL,
    "agency_name" TEXT NOT NULL,
    "agency_url" TEXT NOT NULL,
    "agency_timezone" TEXT NOT NULL,

    CONSTRAINT "agencies_pkey" PRIMARY KEY ("agency_id")
);

-- CreateTable
CREATE TABLE "routes" (
    "route_id" TEXT NOT NULL,
    "agency_id" TEXT,
    "route_short_name" TEXT,
    "route_long_name" TEXT,
    "route_type" INTEGER NOT NULL,

    CONSTRAINT "routes_pkey" PRIMARY KEY ("route_id")
);

-- CreateTable
CREATE TABLE "stops" (
    "stop_id" TEXT NOT NULL,
    "stop_code" TEXT,
    "stop_name" TEXT NOT NULL,
    "stop_lat" DOUBLE PRECISION NOT NULL,
    "stop_lon" DOUBLE PRECISION NOT NULL,
    "location_type" INTEGER NOT NULL DEFAULT 0,
    "parent_station" TEXT,

    CONSTRAINT "stops_pkey" PRIMARY KEY ("stop_id")
);

-- CreateTable
CREATE TABLE "calendar" (
    "service_id" TEXT NOT NULL,
    "monday" BOOLEAN NOT NULL,
    "tuesday" BOOLEAN NOT NULL,
    "wednesday" BOOLEAN NOT NULL,
    "thursday" BOOLEAN NOT NULL,
    "friday" BOOLEAN NOT NULL,
    "saturday" BOOLEAN NOT NULL,
    "sunday" BOOLEAN NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,

    CONSTRAINT "calendar_pkey" PRIMARY KEY ("service_id")
);

-- CreateTable
CREATE TABLE "calendar_dates" (
    "service_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "exception_type" INTEGER NOT NULL,

    CONSTRAINT "calendar_dates_pkey" PRIMARY KEY ("service_id","date")
);

-- CreateTable
CREATE TABLE "trips" (
    "trip_id" TEXT NOT NULL,
    "route_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "trip_headsign" TEXT,
    "direction_id" INTEGER,
    "shape_id" TEXT,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("trip_id")
);

-- CreateTable
CREATE TABLE "stop_times" (
    "trip_id" TEXT NOT NULL,
    "stop_sequence" INTEGER NOT NULL,
    "stop_id" TEXT NOT NULL,
    "arrival_seconds" INTEGER NOT NULL,
    "departure_seconds" INTEGER NOT NULL,
    "stop_headsign" TEXT,

    CONSTRAINT "stop_times_pkey" PRIMARY KEY ("trip_id","stop_sequence")
);

-- CreateTable
CREATE TABLE "gtfs_imports" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "status" "GtfsImportStatus" NOT NULL DEFAULT 'RUNNING',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "row_counts" JSONB,
    "error" TEXT,

    CONSTRAINT "gtfs_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stops_stop_code_idx" ON "stops"("stop_code");

-- CreateIndex
CREATE INDEX "trips_route_id_idx" ON "trips"("route_id");

-- CreateIndex
CREATE INDEX "trips_service_id_idx" ON "trips"("service_id");

-- CreateIndex
CREATE INDEX "stop_times_stop_id_departure_seconds_idx" ON "stop_times"("stop_id", "departure_seconds");

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "agencies"("agency_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("route_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stop_times" ADD CONSTRAINT "stop_times_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("trip_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stop_times" ADD CONSTRAINT "stop_times_stop_id_fkey" FOREIGN KEY ("stop_id") REFERENCES "stops"("stop_id") ON DELETE CASCADE ON UPDATE CASCADE;
