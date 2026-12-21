-- CreateEnum
CREATE TYPE "LuasLine" AS ENUM ('red', 'green');

-- CreateTable
CREATE TABLE "luas_stops" (
    "luas_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "line" "LuasLine" NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "park_ride" BOOLEAN NOT NULL,
    "cycle_ride" BOOLEAN NOT NULL,

    CONSTRAINT "luas_stops_pkey" PRIMARY KEY ("luas_code")
);

-- CreateTable
CREATE TABLE "luas_platforms" (
    "stop_id" TEXT NOT NULL,
    "luas_code" TEXT NOT NULL,

    CONSTRAINT "luas_platforms_pkey" PRIMARY KEY ("stop_id")
);

-- CreateIndex
CREATE INDEX "luas_platforms_luas_code_idx" ON "luas_platforms"("luas_code");

-- AddForeignKey
ALTER TABLE "luas_platforms" ADD CONSTRAINT "luas_platforms_luas_code_fkey" FOREIGN KEY ("luas_code") REFERENCES "luas_stops"("luas_code") ON DELETE CASCADE ON UPDATE CASCADE;
