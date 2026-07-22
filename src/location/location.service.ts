import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Location } from './location.entity';
import { OpenMeteoClient } from '../common/open-meteo.client';

@Injectable()
export class LocationService {
  private readonly logger = new Logger(LocationService.name);

  constructor(
    @InjectRepository(Location)
    private readonly locationRepo: Repository<Location>,
    private readonly openMeteo: OpenMeteoClient,
  ) {}

  async resolveCity(city: string): Promise<Location> {
    const existing = await this.locationRepo.findOne({
      where: { cityName: city.trim() },
    });
    if (existing) return existing;

    const geo = await this.openMeteo.geocode(city);
    if (!geo) {
      throw new NotFoundException(
        `City "${city}" not found. Please use an exact city name.`,
      );
    }

    this.logger.log(`Persisting new location: ${geo.name}`);
    const location = this.locationRepo.create({
      cityName: geo.name,
      latitude: geo.latitude,
      longitude: geo.longitude,
      country: geo.country,
    });

    return this.locationRepo.save(location);
  }
}
