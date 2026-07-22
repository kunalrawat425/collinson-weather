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

    // Step 1: read all records for the date range from DB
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

    // Step 2: per-record staleness check — build a map of only fresh records
    const now = Date.now();
    const freshMap = new Map<string, WeatherRecord>();

    for (const record of existing) {
      const ageMs = now - record.fetchedAt.getTime();
      const isStale = ageMs >= STALE_THRESHOLD_MS;
      this.logger.debug(
        `[staleness] city="${location.cityName}" date=${record.forecastDate} age=${Math.round(ageMs / 1000)}s stale=${isStale}`,
      );
      if (!isStale) {
        freshMap.set(record.forecastDate, record);
      }
    }

    const missingDates = dateRange.filter((d) => !existing.find((r) => r.forecastDate === d));
    const staleDates = existing
      .filter((r) => !freshMap.has(r.forecastDate))
      .map((r) => r.forecastDate);
    const missingOrStaleDates = dateRange.filter((d) => !freshMap.has(d));

    this.logger.log(
      `[getRecords] city="${location.cityName}" total=${dateRange.length} fresh=${freshMap.size} stale=${staleDates.length} missing=${missingDates.length}`,
    );

    if (staleDates.length)
      this.logger.log(`[getRecords] stale dates: [${staleDates.join(', ')}]`);
    if (missingDates.length)
      this.logger.log(`[getRecords] missing dates: [${missingDates.join(', ')}]`);

    // Step 3: delta fetch — only if any date is missing or stale
    if (missingOrStaleDates.length > 0) {
      // Open-Meteo always returns a window from today, so we fetch enough days
      // to cover the furthest stale/missing date. Fresh dates in-range get
      // upserted too (harmless — same data, refreshes fetched_at).
      const furthestIndex = Math.max(
        ...missingOrStaleDates.map((d) => dateRange.indexOf(d)),
      );
      const fetchDays = furthestIndex + 1;

      this.logger.log(
        `[getRecords] delta fetch city="${location.cityName}" stale/missing=[${missingOrStaleDates.join(', ')}] fetchDays=${fetchDays} (furthest index=${furthestIndex})`,
      );

      await this.fetchAndUpsert(location, fetchDays);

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
        `[getRecords] refresh complete city="${location.cityName}" records=${refreshed.length}`,
      );
      return refreshed;
    }

    this.logger.log(
      `[getRecords] all fresh — served from DB city="${location.cityName}" records=${freshMap.size}`,
    );
    return Array.from(freshMap.values());
  }

  private async fetchAndUpsert(location: Location, days: number): Promise<void> {
    this.logger.log(
      `[fetchAndUpsert] calling Open-Meteo city="${location.cityName}" days=${days}`,
    );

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
      await this.weatherRepo
        .createQueryBuilder()
        .insert()
        .into(WeatherRecord)
        .values(
          forecasts.map((forecast) => ({
            location: { id: location.id },
            forecastDate: forecast.date,
            temperatureMax: forecast.temperatureMax,
            temperatureMin: forecast.temperatureMin,
            precipitationSum: forecast.precipitationSum,
            snowfallSum: forecast.snowfallSum,
            windSpeedMax: forecast.windSpeedMax,
            uvIndexMax: forecast.uvIndexMax,
            weatherCode: forecast.weatherCode,
          })),
        )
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

      this.logger.debug(
        `[fetchAndUpsert] bulk upserted ${forecasts.length} records city="${location.cityName}"`,
      );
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
    // Pure string arithmetic avoids local-time getDate/setDate shifting dates
    // in west-of-UTC server timezones.
    const [y, m, d] = from.split('-').map(Number);
    return Array.from({ length: days }, (_, i) => {
      const dt = new Date(Date.UTC(y, m - 1, d + i));
      return dt.toISOString().split('T')[0];
    });
  }
}
