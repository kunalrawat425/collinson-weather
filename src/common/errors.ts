import { HttpException, HttpStatus } from '@nestjs/common';

export function errorStack(err: unknown): string | undefined {
  return err instanceof Error ? err.stack : String(err);
}

export class ThirdPartyServiceError extends HttpException {
  constructor(service: string, reason: string, cause?: unknown) {
    super(
      {
        message: `${service} unavailable: ${reason}`,
        service,
        code: 'THIRD_PARTY_ERROR',
      },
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

// WMO 4677 weather interpretation codes
export enum WmoCode {
  ClearSky = 0,
  MainlyClear = 1,
  PartlyCloudy = 2,
  Overcast = 3,
  DrizzleLight = 51,
  DrizzleModerate = 53,
  DrizzleDense = 55,
  RainSlight = 61,
  RainModerate = 63,
  RainHeavy = 65,
  SnowSlight = 71,
  SnowModerate = 73,
  SnowHeavy = 75,
  SnowGrains = 77,
  RainShowerSlight = 80,
  RainShowerModerate = 81,
  RainShowerViolent = 82,
  SnowShowerSlight = 85,
  SnowShowerHeavy = 86,
  ThunderstormSlight = 95,
  ThunderstormHailSlight = 96,
  ThunderstormHailHeavy = 99,
}

export const CLEAR_CODES = new Set<WmoCode>([
  WmoCode.ClearSky,
  WmoCode.MainlyClear,
  WmoCode.PartlyCloudy,
]);

export const SNOW_CODES = new Set<WmoCode>([
  WmoCode.SnowSlight,
  WmoCode.SnowModerate,
  WmoCode.SnowHeavy,
  WmoCode.SnowGrains,
  WmoCode.SnowShowerSlight,
  WmoCode.SnowShowerHeavy,
]);

export const RAIN_CODES = new Set<WmoCode>([
  WmoCode.DrizzleLight,
  WmoCode.DrizzleModerate,
  WmoCode.DrizzleDense,
  WmoCode.RainSlight,
  WmoCode.RainModerate,
  WmoCode.RainHeavy,
  WmoCode.RainShowerSlight,
  WmoCode.RainShowerModerate,
  WmoCode.RainShowerViolent,
  WmoCode.ThunderstormSlight,
  WmoCode.ThunderstormHailSlight,
  WmoCode.ThunderstormHailHeavy,
]);
