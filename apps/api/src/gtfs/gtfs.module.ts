import { Module } from '@nestjs/common';
import { LuasModule } from '../luas/luas.module';
import { DailyImportService } from './daily-import.service';
import { GtfsImporterService } from './gtfs-importer.service';
import { TimetableUpdaterService } from './timetable-updater.service';

@Module({
  imports: [LuasModule],
  providers: [GtfsImporterService, TimetableUpdaterService, DailyImportService],
  exports: [GtfsImporterService, TimetableUpdaterService, DailyImportService],
})
export class GtfsModule {}
