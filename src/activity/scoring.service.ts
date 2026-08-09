import { Injectable } from '@nestjs/common';
import { WeatherRecord } from '../weather/weather-record.entity';
import { CLEAR_CODES, RAIN_CODES, SNOW_CODES } from '../common/errors';
import { ActivityType } from './activity.types';

export type ActivityScores = Record<ActivityType, number>;

const SKIING = {
  SNOWFALL_HIGH_CM: 5,
  SNOWFALL_LOW_CM: 1,
  TEMP_FREEZE_C: 0,
  TEMP_COLD_C: 2,
  WIND_SAFE_KMH: 40,
  WIND_MARGINAL_KMH: 60,
} as const;

const SURFING = {
  WIND_IDEAL_MIN_KMH: 15,
  WIND_IDEAL_MAX_KMH: 30,
  WIND_ACCEPTABLE_MIN_KMH: 10,
  WIND_ACCEPTABLE_MAX_KMH: 40,
  PRECIP_DRY_MM: 2,
  PRECIP_DAMP_MM: 5,
  TEMP_WARM_C: 20,
  TEMP_COOL_C: 15,
} as const;

const OUTDOOR = {
  PRECIP_DRY_MM: 1,
  PRECIP_LIGHT_MM: 3,
  TEMP_IDEAL_MIN_C: 15,
  TEMP_IDEAL_MAX_C: 25,
  TEMP_OK_MIN_C: 10,
  TEMP_OK_MAX_C: 30,
  UV_PLEASANT_MIN: 3,
  UV_PLEASANT_MAX: 6,
  UV_OK_MAX: 8,
} as const;

const INDOOR = {
  FLOOR_SCORE: 30,
  PRECIP_HEAVY_MM: 10,
  PRECIP_MODERATE_MM: 5,
  PRECIP_LIGHT_MM: 2,
} as const;

function clamp(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

@Injectable()
export class ScoringService {
  scoreAll(record: WeatherRecord): ActivityScores {
    return {
      [ActivityType.Skiing]: this.scoreSkiing(record),
      [ActivityType.Surfing]: this.scoreSurfing(record),
      [ActivityType.OutdoorSightseeing]: this.scoreOutdoorSightseeing(record),
      [ActivityType.IndoorSightseeing]: this.scoreIndoorSightseeing(record),
    };
  }

  scoreSkiing(record: WeatherRecord): number {
    let score = 0;

    if (record.snowfallSum >= SKIING.SNOWFALL_HIGH_CM) score += 40;
    else if (record.snowfallSum >= SKIING.SNOWFALL_LOW_CM) score += 20;

    if (record.temperatureMax <= SKIING.TEMP_FREEZE_C) score += 20;
    else if (record.temperatureMax <= SKIING.TEMP_COLD_C) score += 10;

    if (record.windSpeedMax < SKIING.WIND_SAFE_KMH) score += 20;
    else if (record.windSpeedMax < SKIING.WIND_MARGINAL_KMH) score += 10;

    if (SNOW_CODES.has(record.weatherCode)) score += 20;

    return clamp(score);
  }

  scoreSurfing(record: WeatherRecord): number {
    // No wave height in Open-Meteo free tier — wind speed used as proxy.
    let score = 0;

    const { windSpeedMax, precipitationSum, temperatureMax, weatherCode } =
      record;

    if (
      windSpeedMax >= SURFING.WIND_IDEAL_MIN_KMH &&
      windSpeedMax <= SURFING.WIND_IDEAL_MAX_KMH
    )
      score += 40;
    else if (
      windSpeedMax > SURFING.WIND_ACCEPTABLE_MIN_KMH &&
      windSpeedMax < SURFING.WIND_ACCEPTABLE_MAX_KMH
    )
      score += 20;

    if (precipitationSum < SURFING.PRECIP_DRY_MM) score += 20;
    else if (precipitationSum < SURFING.PRECIP_DAMP_MM) score += 10;

    if (temperatureMax >= SURFING.TEMP_WARM_C) score += 20;
    else if (temperatureMax >= SURFING.TEMP_COOL_C) score += 10;

    if (CLEAR_CODES.has(weatherCode)) score += 20;

    return clamp(score);
  }

  scoreOutdoorSightseeing(record: WeatherRecord): number {
    let score = 0;

    const { precipitationSum, temperatureMax, uvIndexMax, weatherCode } =
      record;

    if (precipitationSum < OUTDOOR.PRECIP_DRY_MM) score += 30;
    else if (precipitationSum < OUTDOOR.PRECIP_LIGHT_MM) score += 15;

    if (
      temperatureMax >= OUTDOOR.TEMP_IDEAL_MIN_C &&
      temperatureMax <= OUTDOOR.TEMP_IDEAL_MAX_C
    )
      score += 30;
    else if (
      temperatureMax >= OUTDOOR.TEMP_OK_MIN_C &&
      temperatureMax <= OUTDOOR.TEMP_OK_MAX_C
    )
      score += 15;

    if (
      uvIndexMax >= OUTDOOR.UV_PLEASANT_MIN &&
      uvIndexMax <= OUTDOOR.UV_PLEASANT_MAX
    )
      score += 20;
    else if (
      uvIndexMax > OUTDOOR.UV_PLEASANT_MAX &&
      uvIndexMax <= OUTDOOR.UV_OK_MAX
    )
      score += 10;

    if (CLEAR_CODES.has(weatherCode)) score += 20;

    return clamp(score);
  }

  scoreIndoorSightseeing(record: WeatherRecord): number {
    // Floor of 30 — cultural activities are always viable regardless of weather.
    let score = INDOOR.FLOOR_SCORE;

    const { precipitationSum, weatherCode } = record;

    if (precipitationSum >= INDOOR.PRECIP_HEAVY_MM) score += 40;
    else if (precipitationSum >= INDOOR.PRECIP_MODERATE_MM) score += 25;
    else if (precipitationSum >= INDOOR.PRECIP_LIGHT_MM) score += 10;

    if (RAIN_CODES.has(weatherCode) || SNOW_CODES.has(weatherCode)) score += 30;

    return clamp(score);
  }

  rankActivities(scores: ActivityScores): ActivityType[] {
    return (Object.keys(scores) as ActivityType[]).sort(
      (a, b) => scores[b] - scores[a],
    );
  }
}
