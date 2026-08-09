import { Resolver, Query, Args, Int } from '@nestjs/graphql';
import { ActivityService } from './activity.service';
import { ActivityForecastResult } from './dto/activity-forecast.type';

@Resolver()
export class ActivityResolver {
  constructor(private readonly activityService: ActivityService) {}

  @Query(() => ActivityForecastResult, {
    description:
      'Get N-day activity ranking forecast for a city (max 16 days, Open-Meteo free tier)',
  })
  async getActivityForecast(
    @Args('city', { description: 'Exact city name (e.g. "London")' })
    city: string,
    @Args('days', {
      type: () => Int,
      defaultValue: 7,
      description: 'Number of forecast days (1–16, default 7)',
    })
    days: number,
  ): Promise<ActivityForecastResult> {
    return this.activityService.getForecast(city, days);
  }
}
