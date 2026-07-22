import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { Location } from '../location/location.entity';

@Entity('weather_records')
@Index(['location', 'forecastDate'], { unique: true })
export class WeatherRecord {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Location, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location: Location;

  @Column({ type: 'date', name: 'forecast_date' })
  forecastDate: string;

  @Column({ type: 'float', name: 'temperature_max' })
  temperatureMax: number;

  @Column({ type: 'float', name: 'temperature_min' })
  temperatureMin: number;

  @Column({ type: 'float', name: 'precipitation_sum' })
  precipitationSum: number;

  @Column({ type: 'float', name: 'snowfall_sum' })
  snowfallSum: number;

  @Column({ type: 'float', name: 'wind_speed_max' })
  windSpeedMax: number;

  @Column({ type: 'float', name: 'uv_index_max' })
  uvIndexMax: number;

  @Column({ name: 'weather_code' })
  weatherCode: number;

  @UpdateDateColumn({ name: 'fetched_at' })
  fetchedAt: Date;
}
