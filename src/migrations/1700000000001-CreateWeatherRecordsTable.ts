import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWeatherRecordsTable1700000000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "weather_records" (
        "id"               SERIAL PRIMARY KEY,
        "location_id"      INTEGER NOT NULL REFERENCES "locations"("id") ON DELETE CASCADE,
        "forecast_date"    DATE    NOT NULL,
        "temperature_max"  FLOAT   NOT NULL,
        "temperature_min"  FLOAT   NOT NULL,
        "precipitation_sum" FLOAT  NOT NULL,
        "snowfall_sum"     FLOAT   NOT NULL,
        "wind_speed_max"   FLOAT   NOT NULL,
        "uv_index_max"     FLOAT   NOT NULL,
        "weather_code"     INTEGER NOT NULL,
        "fetched_at"       TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_weather_location_date" UNIQUE ("location_id", "forecast_date")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_weather_location_date"
      ON "weather_records" ("location_id", "forecast_date")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "weather_records"`);
  }
}
