-- DropIndex
DROP INDEX "stop_times_stop_id_departure_seconds_idx";

-- AlterTable
ALTER TABLE "stop_times" ADD COLUMN     "pickup_type" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "stop_times_stop_id_arrival_seconds_idx" ON "stop_times"("stop_id", "arrival_seconds");

-- CreateIndex
CREATE INDEX "stops_parent_station_idx" ON "stops"("parent_station");

