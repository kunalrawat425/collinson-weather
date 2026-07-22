import { Injectable } from '@nestjs/common';
import { WeatherRecord } from '../weather/weather-record.entity';

export interface ActivityScores {
  skiing: number;
  surfing: number;
  outdoorSightseeing: number;
  indoorSightseeing: number;
}

// WMO weather code groups
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const CLEAR_CODES = new Set([0, 1, 2]);
const RAIN_CODES = new Set([51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99]);

function clamp(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

@Injectable()
export class ScoringService {
  scoreAll(record: WeatherRecord): ActivityScores {
    return {
      skiing: this.scoreSkiing(record),
      surfing: this.scoreSurfing(record),
      outdoorSightseeing: this.scoreOutdoorSightseeing(record),
      indoorSightseeing: this.scoreIndoorSightseeing(record),
    };
  }

  scoreSkiing(r: WeatherRecord): number {
    let score = 0;
    // Snow on the ground / falling — primary signal
    if (r.snowfallSum >= 5) score += 40;
    else if (r.snowfallSum >= 1) score += 20;

    // Cold enough for snow to hold
    if (r.temperatureMax <= 0) score += 20;
    else if (r.temperatureMax <= 2) score += 10;

    // Not too windy
    if (r.windSpeedMax < 40) score += 20;
    else if (r.windSpeedMax < 60) score += 10;

    // Weather code confirms snow
    if (SNOW_CODES.has(r.weatherCode)) score += 20;

    return clamp(score);
  }

  scoreSurfing(r: WeatherRecord): number {
    // Assumption: no wave height in Open-Meteo free tier.
    // Wind speed used as proxy — 15-30 km/h = ideal offshore wind.
    let score = 0;

    if (r.windSpeedMax >= 15 && r.windSpeedMax <= 30) score += 40;
    else if (r.windSpeedMax > 10 && r.windSpeedMax < 40) score += 20;

    // Dry enough to be on the beach
    if (r.precipitationSum < 2) score += 20;
    else if (r.precipitationSum < 5) score += 10;

    // Warm enough to surf
    if (r.temperatureMax >= 20) score += 20;
    else if (r.temperatureMax >= 15) score += 10;

    // Clear skies
    if (CLEAR_CODES.has(r.weatherCode)) score += 20;

    return clamp(score);
  }

  scoreOutdoorSightseeing(r: WeatherRecord): number {
    let score = 0;

    // No rain
    if (r.precipitationSum < 1) score += 30;
    else if (r.precipitationSum < 3) score += 15;

    // Pleasant temperature
    if (r.temperatureMax >= 15 && r.temperatureMax <= 25) score += 30;
    else if (r.temperatureMax >= 10 && r.temperatureMax <= 30) score += 15;

    // UV not scorching
    if (r.uvIndexMax >= 3 && r.uvIndexMax <= 6) score += 20;
    else if (r.uvIndexMax > 6 && r.uvIndexMax <= 8) score += 10;

    // Clear/partly cloudy
    if (CLEAR_CODES.has(r.weatherCode)) score += 20;

    return clamp(score);
  }

  scoreIndoorSightseeing(r: WeatherRecord): number {
    // Floor of 30 — cultural activities are always viable
    let score = 30;

    // Bad weather pushes people indoors
    if (r.precipitationSum >= 10) score += 40;
    else if (r.precipitationSum >= 5) score += 25;
    else if (r.precipitationSum >= 2) score += 10;

    if (RAIN_CODES.has(r.weatherCode) || SNOW_CODES.has(r.weatherCode)) {
      score += 30;
    }

    return clamp(score);
  }

  rankActivities(scores: ActivityScores): string[] {
    return (Object.entries(scores) as [keyof ActivityScores, number][])
      .sort(([, a], [, b]) => b - a)
      .map(([activity]) => activity);
  }
}
