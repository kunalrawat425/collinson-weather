import { HttpException, HttpStatus } from '@nestjs/common';

export class ThirdPartyServiceError extends HttpException {
  constructor(service: string, reason: string, cause?: unknown) {
    super(
      { message: `${service} unavailable: ${reason}`, service, code: 'THIRD_PARTY_ERROR' },
      HttpStatus.BAD_GATEWAY,
      { cause: cause instanceof Error ? cause : undefined },
    );
  }
}

export class GeocodingServiceError extends ThirdPartyServiceError {
  constructor(reason: string, cause?: unknown) {
    super('Open-Meteo Geocoding', reason, cause);
  }
}

export class ForecastServiceError extends ThirdPartyServiceError {
  constructor(reason: string, cause?: unknown) {
    super('Open-Meteo Forecast', reason, cause);
  }
}
