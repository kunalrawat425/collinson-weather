import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { WeatherRecord } from './weather-record.entity';
import { Location } from '../location/location.entity';
import { OpenMeteoClient } from '../common/open-meteo.client';

const STALE_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour

@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);

  constructor(
    @InjectRepository(WeatherRecord)
    private readonly weatherRepo: Repository<WeatherRecord>,
    private readonly openMeteo: OpenMeteoClient,
  ) {}

  async getRecordsForLocation(
    location: Location,
    days: number = 7,
  ): Promise<WeatherRecord[]> {
    const today = this.todayStr();
    const dateRange = this.buildDateRange(today, days);

    const existing = await this.weatherRepo.find({
      where: { location: { id: location.id }, forecastDate: In(dateRange) },
    });

    const now = Date.now();
    const freshMap = new Map(
      existing
        .filter((r) => now - r.fetchedAt.getTime() < STALE_THRESHOLD_MS)
        .map((r) => [r.forecastDate, r]),
    );

    const missingOrStaleDates = dateRange.filter((d) => !freshMap.has(d));

    if (missingOrStaleDates.length > 0) {
      this.logger.log(
        `Fetching ${missingOrStaleDates.length} missing/stale days for ${location.cityName} (requested ${days} days)`,
      );
      await this.fetchAndUpsert(location, days);
      const refreshed = await this.weatherRepo.find({
        where: { location: { id: location.id }, forecastDate: In(dateRange) },
      });
      return refreshed;
    }

    return Array.from(freshMap.values());
  }

  private async fetchAndUpsert(location: Location, days: number): Promise<void> {
    const forecasts = await this.openMeteo.fetchForecast(
      location.latitude,
      location.longitude,
      days,
    );

    for (const forecast of forecasts) {
      await this.weatherRepo
        .createQueryBuilder()
        .insert()
        .into(WeatherRecord)
        .values({
          location: { id: location.id },
          forecastDate: forecast.date,
          temperatureMax: forecast.temperatureMax,
          temperatureMin: forecast.temperatureMin,
          precipitationSum: forecast.precipitationSum,
          snowfallSum: forecast.snowfallSum,
          windSpeedMax: forecast.windSpeedMax,
          uvIndexMax: forecast.uvIndexMax,
          weatherCode: forecast.weatherCode,
        })
        .orUpdate(
          [
            'temperature_max',
            'temperature_min',
            'precipitation_sum',
            'snowfall_sum',
            'wind_speed_max',
            'uv_index_max',
            'weather_code',
            'fetched_at',
          ],
          ['location_id', 'forecast_date'],
        )
        .execute();
    }
  }

  private todayStr(): string {
    return new Date().toISOString().split('T')[0];
  }

  private buildDateRange(from: string, days: number): string[] {
    const dates: string[] = [];
    const base = new Date(from);
    for (let i = 0; i < days; i++) {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      dates.push(d.toISOString().split('T')[0]);
    }
    return dates;
  }
}
