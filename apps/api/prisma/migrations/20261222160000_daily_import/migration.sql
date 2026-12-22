-- AlterTable
ALTER TABLE "gtfs_imports" ADD COLUMN     "checked_at" TIMESTAMP(3),
ADD COLUMN     "etag" TEXT,
ADD COLUMN     "last_modified" TEXT,
ADD COLUMN     "operators" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- An import made before this counts as the check of its day.
UPDATE "gtfs_imports" SET "checked_at" = "started_at" WHERE "status" = 'SUCCEEDED';
