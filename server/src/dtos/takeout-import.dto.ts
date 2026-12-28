import { createZodDto } from '@immich/nestjs-standard-schema/zod';
import z from 'zod';
import { TakeoutImportStatus } from 'src/enum.js';
import { isoDatetimeToDate } from 'src/validation.js';

const TakeoutImportPartSchema = z
  .object({
    index: z.int().describe('Part index'),
    filename: z.string().describe('Part filename'),
    expectedBytes: z.int().nonnegative().describe('Expected size in bytes'),
    bytesDone: z.int().nonnegative().describe('Bytes downloaded so far'),
    state: z.string().describe('Part state'),
    attempts: z.int().nonnegative().describe('Number of download attempts'),
    lastError: z.string().nullable().describe('Last error message, if any'),
  })
  .describe('Takeout import part')
  .meta({ id: 'TakeoutImportPartDto' });

const TakeoutImportValidateRequestSchema = z
  .object({
    curl: z.string().min(1).describe('cURL text copied from the browser download request'),
    partsTotal: z.int().min(1).max(1000).describe('Total number of Takeout parts'),
  })
  .describe('Takeout import validation request')
  .meta({ id: 'TakeoutImportValidateRequestDto' });

const TakeoutImportValidateResponseSchema = z
  .object({
    sessionValid: z.boolean().describe('Whether the session cookies are valid'),
    part1Size: z.int().nonnegative().describe('Size of part 1 in bytes'),
    estimatedTotalBytes: z.int().nonnegative().nullable().describe('Estimated total size in bytes'),
    canDeriveParts: z.boolean().describe('Whether later parts can be derived from part 1'),
    freeStagingBytes: z.int().nonnegative().describe('Free staging disk space in bytes'),
    warnings: z.array(z.string()).describe('Warning messages'),
  })
  .describe('Takeout import validation response')
  .meta({ id: 'TakeoutImportValidateResponseDto' });

const TakeoutImportCreateRequestSchema = z
  .object({
    partsTotal: z.int().min(1).max(1000).describe('Total number of Takeout parts'),
    options: z.record(z.string(), z.unknown()).describe('Wizard options'),
  })
  .describe('Takeout import create request')
  .meta({ id: 'TakeoutImportCreateRequestDto' });

const TakeoutImportStatsSchema = z
  .object({
    uploaded: z.int().nonnegative().describe('Assets uploaded'),
    duplicates: z.int().nonnegative().describe('Duplicates skipped'),
    albumsCreated: z.int().nonnegative().describe('Albums created'),
    unmatched: z.int().nonnegative().describe('Unmatched files'),
    errors: z.int().nonnegative().describe('Errors encountered'),
  })
  .describe('Takeout import statistics')
  .meta({ id: 'TakeoutImportStatsDto' });

const TakeoutImportResponseSchema = z
  .object({
    id: z.uuidv4().describe('Import ID'),
    status: z.nativeEnum(TakeoutImportStatus).describe('Import status'),
    partsTotal: z.int().nonnegative().describe('Total number of parts'),
    parts: z.array(TakeoutImportPartSchema).describe('Parts'),
    estimatedTotalBytes: z.int().nonnegative().nullable().describe('Estimated total size in bytes'),
    stats: TakeoutImportStatsSchema.nullable().describe('Import statistics'),
    errorCode: z.string().nullable().describe('Sanitized error code'),
    errorMessage: z.string().nullable().describe('Sanitized error message'),
    stagingPath: z.string().describe('Staging directory path'),
    createdAt: isoDatetimeToDate.describe('Creation date'),
    startedAt: isoDatetimeToDate.nullable().describe('Start date'),
    finishedAt: isoDatetimeToDate.nullable().describe('Finish date'),
    updatedAt: isoDatetimeToDate.describe('Last update date'),
  })
  .describe('Takeout import response')
  .meta({ id: 'TakeoutImportResponseDto' });

export class TakeoutImportValidateRequestDto extends createZodDto(TakeoutImportValidateRequestSchema) {}
export class TakeoutImportValidateResponseDto extends createZodDto(TakeoutImportValidateResponseSchema) {}
export class TakeoutImportCreateRequestDto extends createZodDto(TakeoutImportCreateRequestSchema) {}
export class TakeoutImportResponseDto extends createZodDto(TakeoutImportResponseSchema) {}

export const mapTakeoutImport = (row: {
  id: string;
  status: string;
  partsTotal: number;
  parts: unknown;
  estimatedTotalBytes: number | null;
  stats: unknown;
  errorCode: string | null;
  errorMessage: string | null;
  stagingPath: string;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  updatedAt: Date;
}): TakeoutImportResponseDto => ({
  id: row.id,
  status: row.status as TakeoutImportStatus,
  partsTotal: row.partsTotal,
  parts: Array.isArray(row.parts) ? row.parts : [],
  estimatedTotalBytes: row.estimatedTotalBytes,
  stats: row.stats ? (row.stats as Record<string, unknown>) : null,
  errorCode: row.errorCode,
  errorMessage: row.errorMessage,
  stagingPath: row.stagingPath,
  createdAt: row.createdAt,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
  updatedAt: row.updatedAt,
});
