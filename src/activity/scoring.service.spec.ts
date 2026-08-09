import { ScoringService } from './scoring.service';
import { WeatherRecord } from '../weather/weather-record.entity';
import { Location } from '../location/location.entity';

const makeRecord = (overrides: Partial<WeatherRecord>): WeatherRecord => ({
  id: 1,
  forecastDate: '2024-01-01',
  temperatureMax: 15,
  temperatureMin: 5,
  precipitationSum: 0,
  snowfallSum: 0,
  windSpeedMax: 20,
  uvIndexMax: 4,
  weatherCode: 1,
  fetchedAt: new Date(),
  location: null as unknown as Location,
  ...overrides,
});

describe('ScoringService', () => {
  let service: ScoringService;

  beforeEach(() => {
    service = new ScoringService();
  });

  describe('scoreSkiing', () => {
    it('returns high score with heavy snow and cold', () => {
      const record = makeRecord({
        snowfallSum: 10,
        temperatureMax: -2,
        windSpeedMax: 25,
        weatherCode: 71,
      });
      expect(service.scoreSkiing(record)).toBe(100);
    });

    it('returns 0 for warm, dry, windy day', () => {
      const record = makeRecord({
        snowfallSum: 0,
        temperatureMax: 20,
        windSpeedMax: 70,
        weatherCode: 0,
      });
      expect(service.scoreSkiing(record)).toBe(0);
    });

    it('partial score for light snow and mild wind', () => {
      const record = makeRecord({
        snowfallSum: 2,
        temperatureMax: 1,
        windSpeedMax: 30,
        weatherCode: 2,
      });
      const score = service.scoreSkiing(record);
      expect(score).toBeGreaterThan(0);
      expect(score).toBeLessThan(100);
    });
  });

  describe('scoreSurfing', () => {
    it('returns high score for ideal surf conditions', () => {
      const record = makeRecord({
        windSpeedMax: 20,
        precipitationSum: 0,
        temperatureMax: 22,
        weatherCode: 0,
      });
      expect(service.scoreSurfing(record)).toBe(100);
    });

    it('returns low score in heavy rain and cold', () => {
      const record = makeRecord({
        windSpeedMax: 80,
        precipitationSum: 20,
        temperatureMax: 5,
        weatherCode: 65,
      });
      expect(service.scoreSurfing(record)).toBeLessThan(30);
    });
  });

  describe('scoreOutdoorSightseeing', () => {
    it('max score for perfect day', () => {
      const record = makeRecord({
        precipitationSum: 0,
        temperatureMax: 20,
        uvIndexMax: 4,
        weatherCode: 0,
      });
      expect(service.scoreOutdoorSightseeing(record)).toBe(100);
    });

    it('lower score in rain', () => {
      const rainy = makeRecord({ precipitationSum: 10, weatherCode: 61 });
      const clear = makeRecord({ precipitationSum: 0, weatherCode: 0 });
      expect(service.scoreOutdoorSightseeing(rainy)).toBeLessThan(
        service.scoreOutdoorSightseeing(clear),
      );
    });
  });

  describe('scoreIndoorSightseeing', () => {
    it('always has a floor of 30', () => {
      const record = makeRecord({ precipitationSum: 0, weatherCode: 0 });
      expect(service.scoreIndoorSightseeing(record)).toBeGreaterThanOrEqual(30);
    });

    it('scores higher in heavy rain', () => {
      const clear = makeRecord({ precipitationSum: 0, weatherCode: 0 });
      const rainy = makeRecord({ precipitationSum: 15, weatherCode: 65 });
      expect(service.scoreIndoorSightseeing(rainy)).toBeGreaterThan(
        service.scoreIndoorSightseeing(clear),
      );
    });

    it('caps at 100', () => {
      const record = makeRecord({ precipitationSum: 50, weatherCode: 65 });
      expect(service.scoreIndoorSightseeing(record)).toBeLessThanOrEqual(100);
    });
  });

  describe('rankActivities', () => {
    it('sorts by score descending', () => {
      const scores = {
        skiing: 80,
        surfing: 40,
        outdoorSightseeing: 90,
        indoorSightseeing: 30,
      };
      const ranking = service.rankActivities(scores);
      expect(ranking[0]).toBe('outdoorSightseeing');
      expect(ranking[1]).toBe('skiing');
      expect(ranking[3]).toBe('indoorSightseeing');
    });
  });

  describe('scoreAll', () => {
    it('returns all four activities', () => {
      const record = makeRecord({});
      const result = service.scoreAll(record);
      expect(result).toHaveProperty('skiing');
      expect(result).toHaveProperty('surfing');
      expect(result).toHaveProperty('outdoorSightseeing');
      expect(result).toHaveProperty('indoorSightseeing');
    });
  });
});
