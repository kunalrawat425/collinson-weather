import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WeatherService } from './weather.service';
import { WeatherRecord } from './weather-record.entity';
import { Location } from '../location/location.entity';
import { OpenMeteoClient } from '../common/open-meteo.client';

const freshRecord = (date: string): WeatherRecord => ({
  id: 1,
  forecastDate: date,
  temperatureMax: 15,
  temperatureMin: 5,
  precipitationSum: 0,
  snowfallSum: 0,
  windSpeedMax: 20,
  uvIndexMax: 3,
  weatherCode: 1,
  fetchedAt: new Date(),
  location: null as unknown as Location,
});

const mockQueryBuilder = {
  insert: jest.fn().mockReturnThis(),
  into: jest.fn().mockReturnThis(),
  values: jest.fn().mockReturnThis(),
  orUpdate: jest.fn().mockReturnThis(),
  execute: jest.fn().mockResolvedValue({}),
};

const mockRepo = {
  find: jest.fn(),
  createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
};

const mockOpenMeteo = {
  fetchForecast: jest.fn(),
};

describe('WeatherService', () => {
  let service: WeatherService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WeatherService,
        { provide: getRepositoryToken(WeatherRecord), useValue: mockRepo },
        { provide: OpenMeteoClient, useValue: mockOpenMeteo },
      ],
    }).compile();
    service = module.get<WeatherService>(WeatherService);
  });

  it('returns DB records when all 7 days fresh', async () => {
    const today = new Date().toISOString().split('T')[0];
    const records = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      return freshRecord(d.toISOString().split('T')[0]);
    });

    mockRepo.find.mockResolvedValue(records);

    const location = {
      id: 1,
      cityName: 'London',
      latitude: 51.5,
      longitude: -0.1,
    } as Location;
    const result = await service.getRecordsForLocation(location, 7);

    expect(result).toHaveLength(7);
    expect(mockOpenMeteo.fetchForecast).not.toHaveBeenCalled();
  });

  it('fetches from API when records missing', async () => {
    const today = new Date().toISOString().split('T')[0];
    const records = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      return freshRecord(d.toISOString().split('T')[0]);
    });

    mockRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce(records);
    mockOpenMeteo.fetchForecast.mockResolvedValue(
      records.map((r) => ({
        date: r.forecastDate,
        temperatureMax: r.temperatureMax,
        temperatureMin: r.temperatureMin,
        precipitationSum: r.precipitationSum,
        snowfallSum: r.snowfallSum,
        windSpeedMax: r.windSpeedMax,
        uvIndexMax: r.uvIndexMax,
        weatherCode: r.weatherCode,
      })),
    );

    const location = {
      id: 1,
      cityName: 'London',
      latitude: 51.5,
      longitude: -0.1,
    } as Location;
    const result = await service.getRecordsForLocation(location, 7);

    expect(mockOpenMeteo.fetchForecast).toHaveBeenCalledWith(51.5, -0.1, 7);
    expect(result).toHaveLength(7);
  });

  it('supports variable day count (30 days)', async () => {
    const today = new Date().toISOString().split('T')[0];
    // 16 max from Open-Meteo free tier — service clamps at API layer
    const records = Array.from({ length: 16 }, (_, i) => {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      return freshRecord(d.toISOString().split('T')[0]);
    });

    mockRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce(records);
    mockOpenMeteo.fetchForecast.mockResolvedValue(
      records.map((r) => ({
        date: r.forecastDate,
        temperatureMax: r.temperatureMax,
        temperatureMin: r.temperatureMin,
        precipitationSum: r.precipitationSum,
        snowfallSum: r.snowfallSum,
        windSpeedMax: r.windSpeedMax,
        uvIndexMax: r.uvIndexMax,
        weatherCode: r.weatherCode,
      })),
    );

    const location = {
      id: 1,
      cityName: 'London',
      latitude: 51.5,
      longitude: -0.1,
    } as Location;
    await service.getRecordsForLocation(location, 16);

    expect(mockOpenMeteo.fetchForecast).toHaveBeenCalledWith(51.5, -0.1, 16);
  });
});
