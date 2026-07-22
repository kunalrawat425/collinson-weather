import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { LocationService } from './location.service';
import { Location } from './location.entity';
import { OpenMeteoClient } from '../common/open-meteo.client';

const mockQb = {
  where: jest.fn().mockReturnThis(),
  getOne: jest.fn(),
};

const mockRepo = {
  createQueryBuilder: jest.fn(() => mockQb),
  create: jest.fn(),
  save: jest.fn(),
};

const mockOpenMeteo = {
  geocode: jest.fn(),
};

describe('LocationService', () => {
  let service: LocationService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LocationService,
        { provide: getRepositoryToken(Location), useValue: mockRepo },
        { provide: OpenMeteoClient, useValue: mockOpenMeteo },
      ],
    }).compile();
    service = module.get<LocationService>(LocationService);
  });

  it('returns existing location from DB without geocoding', async () => {
    const loc = { id: 1, cityName: 'London', latitude: 51.5, longitude: -0.1 };
    mockQb.getOne.mockResolvedValue(loc);
    const result = await service.resolveCity('London');
    expect(result).toBe(loc);
    expect(mockOpenMeteo.geocode).not.toHaveBeenCalled();
  });

  it('geocodes and persists new city', async () => {
    mockQb.getOne.mockResolvedValue(null);
    mockOpenMeteo.geocode.mockResolvedValue({
      name: 'Paris',
      latitude: 48.85,
      longitude: 2.35,
      country: 'France',
    });
    const created = { id: 2, cityName: 'Paris' };
    mockRepo.create.mockReturnValue(created);
    mockRepo.save.mockResolvedValue(created);

    const result = await service.resolveCity('Paris');
    expect(result).toBe(created);
    expect(mockOpenMeteo.geocode).toHaveBeenCalledWith('Paris');
  });

  it('throws NotFoundException for unknown city', async () => {
    mockQb.getOne.mockResolvedValue(null);
    mockOpenMeteo.geocode.mockResolvedValue(null);

    await expect(service.resolveCity('Atlantis')).rejects.toThrow(
      NotFoundException,
    );
  });
});
