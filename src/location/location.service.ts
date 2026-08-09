import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Location } from './location.entity';
import { OpenMeteoClient } from '../common/open-meteo.client';
import { ThirdPartyServiceError, errorStack } from '../common/errors';

@Injectable()
export class LocationService {
  private readonly logger = new Logger(LocationService.name);

  constructor(
    @InjectRepository(Location)
    private readonly locationRepo: Repository<Location>,
    private readonly openMeteo: OpenMeteoClient,
  ) {}

  async resolveCity(city: string): Promise<Location> {
    const trimmed = city.trim();
    // Normalise to the API-cased name for the DB key so "london" and "London"
    // both hit the same row. The geocoder returns the canonical casing; we
    // store that and look up by lowercased input via LOWER().
    const trimmedLower = trimmed.toLowerCase();
    this.logger.log(`[resolveCity] looking up city="${trimmed}"`);

    try {
      const existing = await this.locationRepo
        .createQueryBuilder('l')
        .where('LOWER(l."cityName") = :name', { name: trimmedLower })
        .getOne();

      if (existing) {
        this.logger.log(
          `[resolveCity] cache hit city="${trimmed}" id=${existing.id}`,
        );
        return existing;
      }

      this.logger.log(`[resolveCity] cache miss city="${trimmed}" — geocoding`);

      // ThirdPartyServiceError propagates as-is (BAD_GATEWAY)
      const geo = await this.openMeteo.geocode(trimmed);

      if (!geo) {
        this.logger.warn(
          `[resolveCity] city_rejected city="${trimmed}" reason="no_exact_match"`,
        );
        throw new NotFoundException(
          `City "${trimmed}" not found. Use an exact city name (e.g. "London", "Paris").`,
        );
      }

      this.logger.log(
        `[resolveCity] persisting city="${geo.name}" lat=${geo.latitude} lon=${geo.longitude}`,
      );
      const location = this.locationRepo.create({
        cityName: geo.name,
        latitude: geo.latitude,
        longitude: geo.longitude,
        country: geo.country,
      });

      const saved = await this.locationRepo.save(location);
      this.logger.log(
        `[resolveCity] saved location id=${saved.id} city="${saved.cityName}"`,
      );
      return saved;
    } catch (err) {
      if (
        err instanceof NotFoundException ||
        err instanceof ThirdPartyServiceError
      )
        throw err;
      this.logger.error(
        `[resolveCity] DB error city="${trimmed}"`,
        errorStack(err),
      );
      throw new InternalServerErrorException('Location service unavailable');
    }
  }
}
