import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { WeatherRecord } from './weather-record.entity';
import { Location } from '../location/location.entity';
import { OpenMeteoClient } from '../common/open-meteo.client';
import { ThirdPartyServiceError } from '../common/errors';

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

    this.logger.log(
      `[getRecords] city="${location.cityName}" id=${location.id} days=${days} range=${dateRange[0]}..${dateRange[dateRange.length - 1]}`,
    );

    let existing: WeatherRecord[];
    try {
      existing = await this.weatherRepo.find({
        where: { location: { id: location.id }, forecastDate: In(dateRange) },
      });
    } catch (err) {
      this.logger.error(
        `[getRecords] DB read failed city="${location.cityName}"`,
        err instanceof Error ? err.stack : String(err),
      );
      throw new InternalServerErrorException('Weather data unavailable — DB read error');
    }

    const now = Date.now();
    const freshMap = new Map(
      existing
        .filter((r) => now - r.fetchedAt.getTime() < STALE_THRESHOLD_MS)
        .map((r) => [r.forecastDate, r]),
    );

    const staleRecords = existing.filter(
      (r) => now - r.fetchedAt.getTime() >= STALE_THRESHOLD_MS,
    );
    const missingDates = dateRange.filter((d) => !existing.find((r) => r.forecastDate === d));
    const missingOrStaleDates = dateRange.filter((d) => !freshMap.has(d));

    this.logger.log(
      `[getRecords] city="${location.cityName}" fresh=${freshMap.size} stale=${staleRecords.length} missing=${missingDates.length}`,
    );

    if (missingOrStaleDates.length > 0) {
      this.logger.log(
        `[getRecords] fetching from Open-Meteo city="${location.cityName}" dates=[${missingOrStaleDates.join(', ')}]`,
      );

      // ThirdPartyServiceError propagates as-is
      await this.fetchAndUpsert(location, days);

      let refreshed: WeatherRecord[];
      try {
        refreshed = await this.weatherRepo.find({
          where: { location: { id: location.id }, forecastDate: In(dateRange) },
        });
      } catch (err) {
        this.logger.error(
          `[getRecords] DB read after upsert failed city="${location.cityName}"`,
          err instanceof Error ? err.stack : String(err),
        );
        throw new InternalServerErrorException('Weather data unavailable — DB read error after refresh');
      }

      this.logger.log(
        `[getRecords] upsert complete city="${location.cityName}" records=${refreshed.length}`,
      );
      return refreshed;
    }

    this.logger.log(
      `[getRecords] served from DB city="${location.cityName}" records=${freshMap.size}`,
    );
    return Array.from(freshMap.values());
  }

  private async fetchAndUpsert(location: Location, days: number): Promise<void> {
    let forecasts;
    try {
      forecasts = await this.openMeteo.fetchForecast(
        location.latitude,
        location.longitude,
        days,
      );
    } catch (err) {
      if (err instanceof ThirdPartyServiceError) throw err;
      this.logger.error(
        `[fetchAndUpsert] unexpected error city="${location.cityName}"`,
        err instanceof Error ? err.stack : String(err),
      );
      throw new InternalServerErrorException('Failed to fetch forecast data');
    }

    this.logger.log(
      `[fetchAndUpsert] upserting ${forecasts.length} records city="${location.cityName}"`,
    );

    try {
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
    } catch (err) {
      this.logger.error(
        `[fetchAndUpsert] DB upsert failed city="${location.cityName}"`,
        err instanceof Error ? err.stack : String(err),
      );
      throw new InternalServerErrorException('Failed to persist weather data');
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
