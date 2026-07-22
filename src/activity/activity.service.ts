import { Injectable } from '@nestjs/common';
import { LocationService } from '../location/location.service';
import { WeatherService } from '../weather/weather.service';
import { ScoringService } from './scoring.service';
import { ActivityForecastResult } from './dto/activity-forecast.type';

@Injectable()
export class ActivityService {
  constructor(
    private readonly locationService: LocationService,
    private readonly weatherService: WeatherService,
    private readonly scoringService: ScoringService,
  ) {}

  async getForecast(city: string, forecastDays: number = 7): Promise<ActivityForecastResult> {
    const location = await this.locationService.resolveCity(city);
    const records = await this.weatherService.getRecordsForLocation(location, forecastDays);

    const days = records
      .sort((a, b) => a.forecastDate.localeCompare(b.forecastDate))
      .map((record) => {
        const scores = this.scoringService.scoreAll(record);
        const ranking = this.scoringService.rankActivities(scores);
        return { date: record.forecastDate, scores, ranking };
      });

    const bestDayPerActivity = this.computeBestDays(days);

    return {
      city: location.cityName,
      latitude: location.latitude,
      longitude: location.longitude,
      days,
      bestDayPerActivity,
    };
  }

  private computeBestDays(
    days: Array<{
      date: string;
      scores: ReturnType<ScoringService['scoreAll']>;
    }>,
  ) {
    const activities = ['skiing', 'surfing', 'outdoorSightseeing', 'indoorSightseeing'] as const;

    return activities.map((activity) => {
      const best = days.reduce((prev, curr) =>
        curr.scores[activity] > prev.scores[activity] ? curr : prev,
      );
      return { activity, date: best.date, score: best.scores[activity] };
    });
  }
}
