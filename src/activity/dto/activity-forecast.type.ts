import { ObjectType, Field, Float } from '@nestjs/graphql';

@ObjectType()
export class ActivityScoresType {
  @Field(() => Float)
  skiing: number;

  @Field(() => Float)
  surfing: number;

  @Field(() => Float)
  outdoorSightseeing: number;

  @Field(() => Float)
  indoorSightseeing: number;
}

@ObjectType()
export class DayForecastType {
  @Field()
  date: string;

  @Field(() => ActivityScoresType)
  scores: ActivityScoresType;

  @Field(() => [String])
  ranking: string[];
}

@ObjectType()
export class BestDayEntry {
  @Field()
  activity: string;

  @Field()
  date: string;

  @Field(() => Float)
  score: number;
}

@ObjectType()
export class ActivityForecastResult {
  @Field()
  city: string;

  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;

  @Field(() => [DayForecastType])
  days: DayForecastType[];

  @Field(() => [BestDayEntry])
  bestDayPerActivity: BestDayEntry[];
}
