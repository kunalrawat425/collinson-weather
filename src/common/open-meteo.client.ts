import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError, AxiosInstance } from 'axios';
import { GeocodingServiceError, ForecastServiceError } from './errors';

interface GeocodingApiResult {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
}

interface GeocodingApiResponse {
  results?: GeocodingApiResult[];
}

interface ForecastApiDaily {
  time: string[];
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  precipitation_sum: number[];
  snowfall_sum: number[];
  wind_speed_10m_max: number[];
  uv_index_max: number[];
  weather_code: number[];
}

interface ForecastApiResponse {
  daily?: ForecastApiDaily;
  reason?: string;
}

export interface GeocodingResult {
  name: string;
  latitude: number;
  longitude: number;
  country: string;
}

export interface DailyForecast {
  date: string;
  temperatureMax: number;
  temperatureMin: number;
  precipitationSum: number;
  snowfallSum: number;
  windSpeedMax: number;
  uvIndexMax: number;
  weatherCode: number;
}

@Injectable()
export class OpenMeteoClient {
  private readonly logger = new Logger(OpenMeteoClient.name);
  private readonly geoClient: AxiosInstance;
  private readonly forecastClient: AxiosInstance;

  constructor(private readonly config: ConfigService) {
    this.geoClient = axios.create({
      baseURL: config.get<string>(
        'OPEN_METEO_GEOCODING_URL',
        'https://geocoding-api.open-meteo.com/v1',
      ),
      timeout: 10000,
    });
    this.forecastClient = axios.create({
      baseURL: config.get<string>(
        'OPEN_METEO_FORECAST_URL',
        'https://api.open-meteo.com/v1',
      ),
      timeout: 10000,
    });
  }

  async geocode(city: string): Promise<GeocodingResult | null> {
    this.logger.log(`[geocode] city="${city}"`);
    try {
      const { data } = await this.geoClient.get<GeocodingApiResponse>(
        '/search',
        { params: { name: city, count: 1, language: 'en', format: 'json' } },
      );

      if (!data.results?.length) {
        this.logger.warn(
          `[geocode] city_not_found input="${city}" apiReturned=null`,
        );
        return null;
      }

      const result: GeocodingApiResult = data.results[0];
      const normalised = (s: string) => s.toLowerCase().trim();

      if (normalised(result.name) !== normalised(city)) {
        this.logger.warn(
          `[geocode] city_not_found input="${city}" apiReturned="${result.name}" reason="no_exact_match"`,
        );
        return null;
      }

      this.logger.log(
        `[geocode] resolved city="${result.name}" lat=${result.latitude} lon=${result.longitude} country="${result.country ?? ''}"`,
      );
      return {
        name: result.name,
        latitude: result.latitude,
        longitude: result.longitude,
        country: result.country ?? '',
      };
    } catch (err) {
      const reason = this.axiosReason(err);
      this.logger.error(
        `[geocode] FAILED city="${city}" reason="${reason}"`,
        this.axiosStack(err),
      );
      throw new GeocodingServiceError(reason, err);
    }
  }

  async fetchForecast(
    latitude: number,
    longitude: number,
    days: number = 7,
  ): Promise<DailyForecast[]> {
    // Open-Meteo free tier supports up to 16 days
    const forecastDays = Math.min(Math.max(1, days), 16);
    this.logger.log(
      `[forecast] lat=${latitude} lon=${longitude} days=${forecastDays}`,
    );

    try {
      const { data } = await this.forecastClient.get<ForecastApiResponse>(
        '/forecast',
        {
          params: {
            latitude,
            longitude,
            daily: [
              'temperature_2m_max',
              'temperature_2m_min',
              'precipitation_sum',
              'snowfall_sum',
              'wind_speed_10m_max',
              'uv_index_max',
              'weather_code',
            ].join(','),
            forecast_days: forecastDays,
            timezone: 'auto',
          },
        },
      );

      const daily = data.daily;
      if (!daily?.time) {
        const reason = data.reason ?? 'missing daily data';
        this.logger.error(
          `[forecast] unexpected API response lat=${latitude} lon=${longitude} reason="${reason}"`,
        );
        throw new ForecastServiceError(reason);
      }
      const records = daily.time.map((date: string, i: number) => ({
        date,
        temperatureMax: daily.temperature_2m_max[i] ?? 0,
        temperatureMin: daily.temperature_2m_min[i] ?? 0,
        precipitationSum: daily.precipitation_sum[i] ?? 0,
        snowfallSum: daily.snowfall_sum[i] ?? 0,
        windSpeedMax: daily.wind_speed_10m_max[i] ?? 0,
        uvIndexMax: daily.uv_index_max[i] ?? 0,
        weatherCode: daily.weather_code[i] ?? 0,
      }));

      this.logger.log(
        `[forecast] received ${records.length} days lat=${latitude} lon=${longitude}`,
      );
      return records;
    } catch (err) {
      const reason = this.axiosReason(err);
      this.logger.error(
        `[forecast] FAILED lat=${latitude} lon=${longitude} reason="${reason}"`,
        this.axiosStack(err),
      );
      throw new ForecastServiceError(reason, err);
    }
  }

  private axiosReason(err: unknown): string {
    if (err instanceof AxiosError) {
      if (err.code === 'ECONNABORTED')
        return `timeout after ${err.config?.timeout}ms`;
      if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED')
        return `host unreachable (${err.code})`;
      if (err.response)
        return `HTTP ${err.response.status} ${err.response.statusText}`;
      return err.message;
    }
    return err instanceof Error ? err.message : String(err);
  }

  private axiosStack(err: unknown): string | undefined {
    return err instanceof Error ? err.stack : undefined;
  }
}
