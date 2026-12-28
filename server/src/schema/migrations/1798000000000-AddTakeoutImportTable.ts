import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`CREATE TABLE "takeout_import" (
  "id" uuid NOT NULL DEFAULT immich_uuid_v7(),
  "ownerId" uuid NOT NULL,
  "status" character varying NOT NULL,
  "options" jsonb NOT NULL,
  "partsTotal" integer NOT NULL DEFAULT 0,
  "parts" jsonb,
  "estimatedTotalBytes" bigint,
  "stats" jsonb,
  "errorCode" character varying,
  "errorMessage" character varying,
  "stagingPath" character varying NOT NULL,
  "apiKeyId" character varying,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  "startedAt" timestamp with time zone,
  "finishedAt" timestamp with time zone,
  "updatedAt" timestamp with time zone NOT NULL DEFAULT now(),
  "updateId" uuid NOT NULL DEFAULT immich_uuid_v7(),
  CONSTRAINT "takeout_import_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT "takeout_import_pkey" PRIMARY KEY ("id")
  );`.execute(db);
  await sql`CREATE INDEX "takeout_import_ownerId_idx" ON "takeout_import" ("ownerId");`.execute(db);
  await sql`CREATE INDEX "takeout_import_status_idx" ON "takeout_import" ("status");`.execute(db);
  await sql`CREATE INDEX "takeout_import_updateId_idx" ON "takeout_import" ("updateId");`.execute(db);
  await sql`CREATE OR REPLACE TRIGGER "takeout_import_updatedAt"
  BEFORE UPDATE ON "takeout_import"
  FOR EACH ROW
  EXECUTE FUNCTION updated_at();`.execute(db);
  await sql`INSERT INTO "migration_overrides" ("name", "value") VALUES ('trigger_takeout_import_updatedAt', '{"type":"trigger","name":"takeout_import_updatedAt","sql":"CREATE OR REPLACE TRIGGER \\"takeout_import_updatedAt\\"\\n  BEFORE UPDATE ON \\"takeout_import\\"\\n  FOR EACH ROW\\n  EXECUTE FUNCTION updated_at();"}'::jsonb);`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP TRIGGER "takeout_import_updatedAt" ON "takeout_import";`.execute(db);
  await sql`DELETE FROM "migration_overrides" WHERE "name" = 'trigger_takeout_import_updatedAt';`.execute(db);
  await sql`DROP TABLE "takeout_import";`.execute(db);
}
