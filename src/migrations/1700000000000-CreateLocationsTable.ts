import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLocationsTable1700000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "locations" (
        "id"          SERIAL PRIMARY KEY,
        "cityName"    VARCHAR NOT NULL UNIQUE,
        "latitude"    FLOAT   NOT NULL,
        "longitude"   FLOAT   NOT NULL,
        "country"     VARCHAR,
        "createdAt"   TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "locations"`);
  }
}
