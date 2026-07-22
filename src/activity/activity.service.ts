import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { LocationService } from '../location/location.service';
import { WeatherService } from '../weather/weather.service';
import { ScoringService } from './scoring.service';
import { ActivityForecastResult } from './dto/activity-forecast.type';
import { ThirdPartyServiceError } from '../common/errors';

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);

  constructor(
    private readonly locationService: LocationService,
    private readonly weatherService: WeatherService,
    private readonly scoringService: ScoringService,
  ) {}

  async getForecast(city: string, forecastDays: number = 7): Promise<ActivityForecastResult> {
    this.logger.log(`[getForecast] city="${city}" days=${forecastDays}`);

    const location = await this.locationService.resolveCity(city);

    const records = await this.weatherService.getRecordsForLocation(location, forecastDays);

    if (!records.length) {
      this.logger.warn(`[getForecast] no weather records returned city="${city}"`);
      throw new InternalServerErrorException('No weather data available for this city');
    }

    this.logger.log(`[getForecast] scoring ${records.length} days for city="${city}"`);

    const days = records
      .sort((a, b) => a.forecastDate.localeCompare(b.forecastDate))
      .map((record) => {
        const scores = this.scoringService.scoreAll(record);
        const ranking = this.scoringService.rankActivities(scores);
        this.logger.debug(
          `[score] date=${record.forecastDate} skiing=${scores.skiing} surfing=${scores.surfing} outdoor=${scores.outdoorSightseeing} indoor=${scores.indoorSightseeing} top=${ranking[0]}`,
        );
        return { date: record.forecastDate, scores, ranking };
      });

    const bestDayPerActivity = this.computeBestDays(days);

    bestDayPerActivity.forEach(({ activity, date, score }) =>
      this.logger.log(`[getForecast] best_day activity=${activity} date=${date} score=${score}`),
    );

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

    const best = days.reduce<Record<string, { date: string; score: number }>>((acc, day) => {
      for (const activity of activities) {
        if (!acc[activity] || day.scores[activity] > acc[activity].score) {
          acc[activity] = { date: day.date, score: day.scores[activity] };
        }
      }
      return acc;
    }, {});

    return activities.map((activity) => ({ activity, ...best[activity] }));
  }
}
