-- CreateEnum
CREATE TYPE "LuasDirection" AS ENUM ('inbound', 'outbound');

-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "direction" "LuasDirection",
ADD COLUMN     "luas_code" TEXT,
ALTER COLUMN "trip_id" DROP NOT NULL,
ALTER COLUMN "service_date" DROP NOT NULL,
ALTER COLUMN "stop_sequence" DROP NOT NULL;
