import { Module } from '@nestjs/common';
import { ActivityResolver } from './activity.resolver';
import { ActivityService } from './activity.service';
import { ScoringService } from './scoring.service';
import { LocationModule } from '../location/location.module';
import { WeatherModule } from '../weather/weather.module';

@Module({
  imports: [LocationModule, WeatherModule],
  providers: [ActivityResolver, ActivityService, ScoringService],
})
export class ActivityModule {}
