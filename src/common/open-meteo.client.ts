import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';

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
    this.logger.log(`Geocoding city: ${city}`);
    const { data } = await this.geoClient.get('/search', {
      params: { name: city, count: 1, language: 'en', format: 'json' },
    });

    if (!data.results?.length) {
      this.logger.warn(`city_not_found: input="${city}" apiReturned=null`);
      return null;
    }

    const result = data.results[0];
    const normalised = (s: string) => s.toLowerCase().trim();

    if (normalised(result.name) !== normalised(city)) {
      this.logger.warn(
        `city_not_found: input="${city}" apiReturned="${result.name}" — no exact match`,
      );
      return null;
    }

    return {
      name: result.name,
      latitude: result.latitude,
      longitude: result.longitude,
      country: result.country ?? '',
    };
  }

  async fetchForecast(
    latitude: number,
    longitude: number,
    days: number = 7,
  ): Promise<DailyForecast[]> {
    // Open-Meteo free tier supports up to 16 days
    const forecastDays = Math.min(Math.max(1, days), 16);
    this.logger.log(
      `Fetching ${forecastDays}-day forecast lat=${latitude} lon=${longitude}`,
    );
    const { data } = await this.forecastClient.get('/forecast', {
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
    });

    const d = data.daily;
    return d.time.map((date: string, i: number) => ({
      date,
      temperatureMax: d.temperature_2m_max[i] ?? 0,
      temperatureMin: d.temperature_2m_min[i] ?? 0,
      precipitationSum: d.precipitation_sum[i] ?? 0,
      snowfallSum: d.snowfall_sum[i] ?? 0,
      windSpeedMax: d.wind_speed_10m_max[i] ?? 0,
      uvIndexMax: d.uv_index_max[i] ?? 0,
      weatherCode: d.weather_code[i] ?? 0,
    }));
  }
}
