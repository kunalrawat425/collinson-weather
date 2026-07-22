import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WeatherRecord } from './weather-record.entity';
import { WeatherService } from './weather.service';
import { OpenMeteoClient } from '../common/open-meteo.client';

@Module({
  imports: [TypeOrmModule.forFeature([WeatherRecord])],
  providers: [WeatherService, OpenMeteoClient],
  exports: [WeatherService],
})
export class WeatherModule {}
