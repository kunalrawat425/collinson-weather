import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { LocationService } from '../location/location.service';
import { WeatherService } from '../weather/weather.service';
import { ScoringService, ActivityScores } from './scoring.service';
import { ActivityForecastResult } from './dto/activity-forecast.type';
import { ActivityType, ALL_ACTIVITIES } from './activity.types';

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);

  constructor(
    private readonly locationService: LocationService,
    private readonly weatherService: WeatherService,
    private readonly scoringService: ScoringService,
  ) {}

  async getForecast(
    city: string,
    forecastDays: number = 7,
  ): Promise<ActivityForecastResult> {
    this.logger.log(`[getForecast] city="${city}" days=${forecastDays}`);

    const location = await this.locationService.resolveCity(city);
    const records = await this.weatherService.getRecordsForLocation(
      location,
      forecastDays,
    );

    if (!records.length) {
      this.logger.warn(
        `[getForecast] no weather records returned city="${city}"`,
      );
      throw new InternalServerErrorException(
        'No weather data available for this city',
      );
    }

    this.logger.log(
      `[getForecast] scoring ${records.length} days for city="${city}"`,
    );

    const days = records
      .sort((a, b) => a.forecastDate.localeCompare(b.forecastDate))
      .map((record) => {
        const scores = this.scoringService.scoreAll(record);
        const ranking = this.scoringService.rankActivities(scores);
        this.logger.debug(
          `[score] date=${record.forecastDate} skiing=${scores[ActivityType.Skiing]} surfing=${scores[ActivityType.Surfing]} outdoor=${scores[ActivityType.OutdoorSightseeing]} indoor=${scores[ActivityType.IndoorSightseeing]} top=${ranking[0]}`,
        );
        return { date: record.forecastDate, scores, ranking };
      });

    const bestDayPerActivity = this.computeBestDays(days);

    bestDayPerActivity.forEach(({ activity, date, score }) =>
      this.logger.log(
        `[getForecast] best_day activity=${activity} date=${date} score=${score}`,
      ),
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
    days: Array<{ date: string; scores: ActivityScores }>,
  ): Array<{ activity: ActivityType; date: string; score: number }> {
    const result: Array<{
      activity: ActivityType;
      date: string;
      score: number;
    }> = [];
    for (const activity of ALL_ACTIVITIES) {
      let best = days[0];
      for (const day of days) {
        if (day.scores[activity] > best.scores[activity]) best = day;
      }
      result.push({ activity, date: best.date, score: best.scores[activity] });
    }
    return result;
  }
}
