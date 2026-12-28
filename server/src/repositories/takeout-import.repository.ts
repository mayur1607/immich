import { Injectable } from '@nestjs/common';
import type { Insertable, Kysely, Updateable } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { columns } from 'src/database.js';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { DB } from 'src/schema/index.js';
import { TakeoutImportTable } from 'src/schema/tables/takeout-import.table.js';
import { asUuid } from 'src/utils/database.js';

export type TakeoutImportSearchOptions = {
  id?: string;
  ownerId?: string;
  status?: string;
};

export type TakeoutImportPart = {
  index: number;
  filename: string;
  expectedBytes: number;
  bytesDone: number;
  state: string;
  attempts: number;
  lastError: string | null;
};

@Injectable()
export class TakeoutImportRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  create(dto: Insertable<TakeoutImportTable>) {
    return this.db
      .insertInto('takeout_import')
      .values(dto)
      .returning(columns.takeout_import)
      .executeTakeFirstOrThrow();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  get(id: string) {
    return this.db
      .selectFrom('takeout_import')
      .select(columns.takeout_import)
      .where('id', '=', asUuid(id))
      .executeTakeFirst();
  }

  @GenerateSql({ params: [{ ownerId: DummyValue.UUID }] })
  searchByOwner(options: TakeoutImportSearchOptions) {
    return this.db
      .selectFrom('takeout_import')
      .select(columns.takeout_import)
      .$if(!!options.ownerId, (qb) => qb.where('ownerId', '=', asUuid(options.ownerId!)))
      .$if(!!options.status, (qb) => qb.where('status', '=', options.status!))
      .orderBy('createdAt', 'desc')
      .execute();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  updateStatus(id: string, status: string) {
    return this.db
      .updateTable('takeout_import')
      .set({ status, updatedAt: new Date() })
      .where('id', '=', asUuid(id))
      .returning(columns.takeout_import)
      .executeTakeFirstOrThrow();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  updateParts(id: string, parts: TakeoutImportPart[]) {
    return this.db
      .updateTable('takeout_import')
      .set({ parts, updatedAt: new Date() })
      .where('id', '=', asUuid(id))
      .returning(columns.takeout_import)
      .executeTakeFirstOrThrow();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  delete(id: string) {
    return this.db.deleteFrom('takeout_import').where('id', '=', asUuid(id)).execute();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  updateStats(id: string, stats: Record<string, unknown>) {
    return this.db
      .updateTable('takeout_import')
      .set({ stats, updatedAt: new Date() })
      .where('id', '=', asUuid(id))
      .returning(columns.takeout_import)
      .executeTakeFirstOrThrow();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  updateError(id: string, errorCode: string, errorMessage: string) {
    return this.db
      .updateTable('takeout_import')
      .set({ errorCode, errorMessage, updatedAt: new Date() })
      .where('id', '=', asUuid(id))
      .returning(columns.takeout_import)
      .executeTakeFirstOrThrow();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  updateApiKeyId(id: string, apiKeyId: string | null) {
    return this.db
      .updateTable('takeout_import')
      .set({ apiKeyId, updatedAt: new Date() })
      .where('id', '=', asUuid(id))
      .returning(columns.takeout_import)
      .executeTakeFirstOrThrow();
  }
}
