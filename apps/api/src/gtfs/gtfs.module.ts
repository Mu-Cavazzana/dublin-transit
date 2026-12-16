import { Module } from '@nestjs/common';
import { GtfsImporterService } from './gtfs-importer.service';

@Module({
  providers: [GtfsImporterService],
  exports: [GtfsImporterService],
})
export class GtfsModule {}
