import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Location } from './location.entity';
import { LocationService } from './location.service';
import { OpenMeteoClient } from '../common/open-meteo.client';

@Module({
  imports: [TypeOrmModule.forFeature([Location])],
  providers: [LocationService, OpenMeteoClient],
  exports: [LocationService],
})
export class LocationModule {}
