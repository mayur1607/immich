import {
  Column,
  CreateDateColumn,
  ForeignKeyColumn,
  Table,
  Timestamp,
  UpdateDateColumn,
  type Generated,
} from '@immich/sql-tools';
import { ColumnType } from 'kysely';
import { TakeoutImportStatus } from 'src/enum.js';
import { PrimaryGeneratedUuidV7Column, UpdateIdColumn, UpdatedAtTrigger } from 'src/decorators.js';
import { UserTable } from 'src/schema/tables/user.table.js';

@Table('takeout_import')
@UpdatedAtTrigger('takeout_import_updatedAt')
export class TakeoutImportTable {
  @PrimaryGeneratedUuidV7Column()
  id!: Generated<string>;

  @ForeignKeyColumn(() => UserTable, { onUpdate: 'CASCADE', onDelete: 'CASCADE' })
  ownerId!: string;

  @Column()
  status!: TakeoutImportStatus;

  @Column({ type: 'jsonb' })
  options!: Record<string, unknown>;

  @Column({ type: 'integer', default: 0 })
  partsTotal!: number;

  @Column({ type: 'jsonb', nullable: true })
  parts!: Array<{
    index: number;
    filename: string;
    expectedBytes: number;
    bytesDone: number;
    state: string;
    attempts: number;
    lastError: string | null;
  }> | null;

  @Column({ type: 'bigint', nullable: true })
  estimatedTotalBytes!: ColumnType<number> | null;

  @Column({ type: 'jsonb', nullable: true })
  stats!: Record<string, unknown> | null;

  @Column({ nullable: true })
  errorCode!: string | null;

  @Column({ nullable: true })
  errorMessage!: string | null;

  @Column()
  stagingPath!: string;

  @Column({ nullable: true })
  apiKeyId!: string | null;

  @CreateDateColumn()
  createdAt!: Generated<Timestamp>;

  @Column({ type: 'timestamp with time zone', nullable: true })
  startedAt!: Timestamp | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  finishedAt!: Timestamp | null;

  @UpdateDateColumn()
  updatedAt!: Generated<Timestamp>;

  @UpdateIdColumn({ index: true })
  updateId!: Generated<string>;
}
