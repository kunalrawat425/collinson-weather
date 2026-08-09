import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { WeatherRecord } from './weather-record.entity';
import { Location } from '../location/location.entity';
import { OpenMeteoClient, DailyForecast } from '../common/open-meteo.client';
import { ThirdPartyServiceError, errorStack } from '../common/errors';

const STALE_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour

interface FreshnessReport {
  freshMap: Map<string, WeatherRecord>;
  staleDates: string[];
  missingDates: string[];
  missingOrStaleDates: string[];
}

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
    const dateRange = this.buildDateRange(this.todayStr(), days);

    this.logger.log(
      `[getRecords] city="${location.cityName}" id=${location.id} days=${days} range=${dateRange[0]}..${dateRange[dateRange.length - 1]}`,
    );

    const existing = await this.readFromDb(location, dateRange);
    const freshness = this.classifyFreshness(existing, dateRange);

    this.logFreshnessReport(location.cityName, dateRange.length, freshness);

    if (freshness.missingOrStaleDates.length === 0) {
      this.logger.log(
        `[getRecords] all fresh — served from DB city="${location.cityName}" records=${freshness.freshMap.size}`,
      );
      return Array.from(freshness.freshMap.values());
    }

    return this.refreshAndReload(
      location,
      freshness.missingOrStaleDates,
      dateRange,
    );
  }

  private async readFromDb(
    location: Location,
    dateRange: string[],
  ): Promise<WeatherRecord[]> {
    try {
      return await this.weatherRepo.find({
        where: { location: { id: location.id }, forecastDate: In(dateRange) },
      });
    } catch (err) {
      this.logger.error(
        `[getRecords] DB read failed city="${location.cityName}"`,
        errorStack(err),
      );
      throw new InternalServerErrorException(
        'Weather data unavailable — DB read error',
      );
    }
  }

  private classifyFreshness(
    existing: WeatherRecord[],
    dateRange: string[],
  ): FreshnessReport {
    const now = Date.now();
    const freshMap = new Map<string, WeatherRecord>();
    const existingDates = new Set(existing.map((r) => r.forecastDate));

    for (const record of existing) {
      const ageMs = now - record.fetchedAt.getTime();
      const isStale = ageMs >= STALE_THRESHOLD_MS;
      this.logger.debug(
        `[staleness] date=${record.forecastDate} age=${Math.round(ageMs / 1000)}s stale=${isStale}`,
      );
      if (!isStale) freshMap.set(record.forecastDate, record);
    }

    const missingDates = dateRange.filter((date) => !existingDates.has(date));
    const staleDates = existing
      .filter((r) => !freshMap.has(r.forecastDate))
      .map((r) => r.forecastDate);
    const missingOrStaleDates = dateRange.filter((date) => !freshMap.has(date));

    return { freshMap, staleDates, missingDates, missingOrStaleDates };
  }

  private logFreshnessReport(
    city: string,
    total: number,
    report: FreshnessReport,
  ): void {
    this.logger.log(
      `[getRecords] city="${city}" total=${total} fresh=${report.freshMap.size} stale=${report.staleDates.length} missing=${report.missingDates.length}`,
    );
    if (report.staleDates.length)
      this.logger.log(
        `[getRecords] stale dates: [${report.staleDates.join(', ')}]`,
      );
    if (report.missingDates.length)
      this.logger.log(
        `[getRecords] missing dates: [${report.missingDates.join(', ')}]`,
      );
  }

  private async refreshAndReload(
    location: Location,
    missingOrStaleDates: string[],
    dateRange: string[],
  ): Promise<WeatherRecord[]> {
    // Open-Meteo returns a window from today, so fetch up to the furthest stale/missing index.
    let furthestIndex = 0;
    for (const date of missingOrStaleDates) {
      const idx = dateRange.indexOf(date);
      if (idx > furthestIndex) furthestIndex = idx;
    }
    const fetchDays = furthestIndex + 1;

    this.logger.log(
      `[getRecords] delta fetch city="${location.cityName}" stale/missing=[${missingOrStaleDates.join(', ')}] fetchDays=${fetchDays}`,
    );

    await this.fetchAndUpsert(location, fetchDays);

    try {
      const refreshed = await this.weatherRepo.find({
        where: { location: { id: location.id }, forecastDate: In(dateRange) },
      });
      this.logger.log(
        `[getRecords] refresh complete city="${location.cityName}" records=${refreshed.length}`,
      );
      return refreshed;
    } catch (err) {
      this.logger.error(
        `[getRecords] DB read after upsert failed city="${location.cityName}"`,
        errorStack(err),
      );
      throw new InternalServerErrorException(
        'Weather data unavailable — DB read error after refresh',
      );
    }
  }

  private async fetchAndUpsert(
    location: Location,
    days: number,
  ): Promise<void> {
    this.logger.log(
      `[fetchAndUpsert] calling Open-Meteo city="${location.cityName}" days=${days}`,
    );

    let forecasts: DailyForecast[];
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
        errorStack(err),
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
          forecasts.map((forecast) =>
            this.toWeatherRecordValues(location.id, forecast),
          ),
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
        errorStack(err),
      );
      throw new InternalServerErrorException('Failed to persist weather data');
    }
  }

  private toWeatherRecordValues(locationId: number, forecast: DailyForecast) {
    return {
      location: { id: locationId },
      forecastDate: forecast.date,
      temperatureMax: forecast.temperatureMax,
      temperatureMin: forecast.temperatureMin,
      precipitationSum: forecast.precipitationSum,
      snowfallSum: forecast.snowfallSum,
      windSpeedMax: forecast.windSpeedMax,
      uvIndexMax: forecast.uvIndexMax,
      weatherCode: forecast.weatherCode,
    };
  }

  private todayStr(): string {
    return new Date().toISOString().split('T')[0];
  }

  private buildDateRange(from: string, days: number): string[] {
    const [y, m, d] = from.split('-').map(Number);
    return Array.from({ length: days }, (_, i) => {
      const dt = new Date(Date.UTC(y, m - 1, d + i));
      return dt.toISOString().split('T')[0];
    });
  }
}
