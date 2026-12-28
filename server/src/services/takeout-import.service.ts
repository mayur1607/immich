import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import { OnJob } from 'src/decorators.js';
import {
  TakeoutImportCreateRequestDto,
  TakeoutImportResponseDto,
  TakeoutImportValidateRequestDto,
  TakeoutImportValidateResponseDto,
  mapTakeoutImport,
} from 'src/dtos/takeout-import.dto.js';
import { SystemConfig } from 'src/dtos/config.dto.js';
import {
  JobName,
  JobStatus,
  Permission,
  QueueName,
  TakeoutImportStatus,
} from 'src/enum.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { Resource } from 'src/resource-paths.js';
import { BaseService } from 'src/services/base.service.js';
import type { ITakeoutDownloadJob, ITakeoutImportJob } from 'src/types.js';
import {
  derivePartUrl,
  extractPartInfo,
  isAllowedHost,
  parseCurl,
} from 'src/utils/takeout-curl.js';
import { sanitizeError, sanitizeLog } from 'src/utils/takeout-redaction.js';

const TAKEOUT_SECRET_PREFIX = 'takeout-import:session:';
const SECRET_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_PARTS_DEFAULT = 200;
const ZIP_SIGNATURE = Buffer.from('PK\x03\x04');

/** Permissions immich-go needs for a Google Photos Takeout import (per immich-go installation docs). */
const TAKEOUT_API_KEY_PERMISSIONS: Permission[] = [
  Permission.AssetRead,
  Permission.AssetStatistics,
  Permission.AssetUpdate,
  Permission.AssetUpload,
  Permission.AssetCopy,
  Permission.AssetDelete,
  Permission.AssetDownload,
  Permission.AlbumCreate,
  Permission.AlbumRead,
  Permission.AlbumAssetCreate,
  Permission.ServerAbout,
  Permission.StackCreate,
  Permission.TagAsset,
  Permission.TagCreate,
  Permission.UserRead,
  Permission.JobCreate,
  Permission.JobRead,
];

@Injectable()
export class TakeoutImportService extends BaseService {
  private redis?: Redis;

  private get takeoutImportEnabled(config: SystemConfig): boolean {
    return config.takeoutImport.enabled;
  }

  private get maxParts(): number {
    return MAX_PARTS_DEFAULT;
  }

  private async getRedis(): Promise<Redis> {
    if (!this.redis) {
      const { redis } = this.configRepository.getEnv();
      this.redis = new Redis({ ...redis, lazyConnect: true });
    }
    return this.redis;
  }

  private secretKey(importId: string): string {
    return `${TAKEOUT_SECRET_PREFIX}${importId}`;
  }

  private stagingRoot(): string {
    const env = this.configRepository.getEnv();
    const mediaLocation = env.storage.mediaLocation;
    const base = mediaLocation ?? '/data';
    return join(base, 'takeout-staging');
  }

  private importStagingPath(importId: string): string {
    return join(this.stagingRoot(), importId);
  }

  async validate(
    auth: AuthDto,
    dto: TakeoutImportValidateRequestDto,
  ): Promise<TakeoutImportValidateResponseDto> {
    const config = await this.getResolvedConfig({ withCache: false });
    if (!this.takeoutImportEnabled(config.config)) {
      throw new BadRequestException('Takeout import is disabled');
    }

    if (dto.partsTotal > this.maxParts) {
      throw new BadRequestException(`Parts total exceeds maximum of ${this.maxParts}`);
    }

    let parsed;
    try {
      parsed = parseCurl(dto.curl);
    } catch (error) {
      const { message } = sanitizeError(error);
      throw new BadRequestException(message);
    }

    if (!isAllowedHost(parsed.url)) {
      throw new BadRequestException('Download host is not allowed');
    }

    // Probe part 1 with a one-byte ranged request
    let part1Size: number | null = null;
    let sessionValid = false;
    let canDeriveParts = false;
    const warnings: string[] = [];

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);

      const response = await fetch(parsed.url, {
        headers: { ...parsed.headers, Range: 'bytes=0-0' },
        signal: controller.signal,
        redirect: 'manual',
      });

      clearTimeout(timeout);

      sessionValid = response.status === 206 || response.status === 200;

      const contentRange = response.headers.get('content-range');
      if (contentRange) {
        const match = contentRange.match(/\/(\d+)$/);
        if (match) {
          part1Size = parseInt(match[1], 10);
        }
      } else if (response.status === 200) {
        const contentLength = response.headers.get('content-length');
        if (contentLength) {
          part1Size = parseInt(contentLength, 10);
        }
      }

      const partInfo = extractPartInfo(parsed.url);
      canDeriveParts = !!partInfo;

      if (!canDeriveParts) {
        warnings.push('Could not derive part URLs; one cURL per part may be required');
      }

      await response.body?.cancel();
    } catch (error) {
      const { message } = sanitizeError(error);
      this.logger.warn(`Takeout validation probe failed: ${sanitizeLog(message)}`);
      throw new BadRequestException(`Session probe failed: ${message}`);
    }

    let freeStagingBytes = 0;
    try {
      const staging = this.stagingRoot();
      if (!existsSync(staging)) {
        mkdirSync(staging, { recursive: true });
      }
    } catch {
      // ignore
    }

    return {
      sessionValid,
      part1Size: part1Size ?? 0,
      estimatedTotalBytes: part1Size ? part1Size * dto.partsTotal : null,
      canDeriveParts,
      freeStagingBytes,
      warnings,
    };
  }

  async create(
    auth: AuthDto,
    dto: TakeoutImportCreateRequestDto,
  ): Promise<TakeoutImportResponseDto> {
    const config = await this.getResolvedConfig({ withCache: false });
    if (!this.takeoutImportEnabled(config.config)) {
      throw new BadRequestException('Takeout import is disabled');
    }

    await this.requireAccess({
      auth,
      permission: Permission.Upload,
      ids: [],
    });

    // Ensure only one active import at a time (instance-wide)
    const existing = await this.takeoutImportRepository.searchByOwner({});
    const active = existing.some(
      (row) =>
        row.status === TakeoutImportStatus.Downloading ||
        row.status === TakeoutImportStatus.WaitingForSession ||
        row.status === TakeoutImportStatus.Importing,
    );
    if (active) {
      throw new BadRequestException('An import is already in progress');
    }

    const parts = Array.from({ length: dto.partsTotal }, (_, i) => ({
      index: i,
      filename: '',
      expectedBytes: 0,
      bytesDone: 0,
      state: 'pending',
      attempts: 0,
      lastError: null,
    }));

    const stagingPath = this.importStagingPath(createHash('sha256').update(`${Date.now()}-${auth.user.id}`).digest('hex').slice(0, 16));
    mkdirSync(stagingPath, { recursive: true });

    const row = await this.takeoutImportRepository.create({
      ownerId: auth.user.id,
      status: TakeoutImportStatus.Queued,
      options: dto.options,
      partsTotal: dto.partsTotal,
      parts,
      estimatedTotalBytes: null,
      stats: null,
      errorCode: null,
      errorMessage: null,
      stagingPath,
      apiKeyId: null,
    });

    await this.jobRepository.queue({
      name: JobName.TakeoutDownload,
      data: { importId: row.id, partIndex: 0 },
    });

    this.logger.log(`Created takeout import ${row.id} for user ${auth.user.id}`);
    await this.resourceRepository.send({
      userIds: [auth.user.id],
      changed: [Resource.takeoutImport({ id: row.id })],
    });

    return mapTakeoutImport(row);
  }

  async submitSession(
    auth: AuthDto,
    importId: string,
    curl: string,
  ): Promise<TakeoutImportResponseDto> {
    const config = await this.getResolvedConfig({ withCache: false });
    if (!this.takeoutImportEnabled(config.config)) {
      throw new BadRequestException('Takeout import is disabled');
    }

    let parsed;
    try {
      parsed = parseCurl(curl);
    } catch (error) {
      const { message } = sanitizeError(error);
      throw new BadRequestException(message);
    }

    if (!isAllowedHost(parsed.url)) {
      throw new BadRequestException('Download host is not allowed');
    }

    const row = await this.takeoutImportRepository.get(importId);
    if (!row) {
      throw new BadRequestException('Takeout import not found');
    }
    if (row.ownerId !== auth.user.id) {
      throw new BadRequestException('Takeout import not found');
    }

    // Store the parsed session secret in Redis with sliding TTL
    const secret = JSON.stringify({
      url: parsed.url,
      headers: parsed.headers,
      cookie: parsed.cookie,
    });
    const redis = await this.getRedis();
    await redis.set(this.secretKey(importId), secret, 'PX', SECRET_TTL_MS);

    // Move from waiting_for_session back to downloading if needed
    if (row.status === TakeoutImportStatus.WaitingForSession) {
      await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Downloading);
    }

    // Resume download at the next pending part
    const parts = (row.parts ?? []) as any[];
    const pendingPart = parts.find((p) => p.state === 'pending');
    const partIndex = pendingPart ? pendingPart.index : 0;

    await this.jobRepository.queue({
      name: JobName.TakeoutDownload,
      data: { importId, partIndex },
    });

    this.logger.log(`Session submitted for takeout import ${importId}`);
    const updated = await this.takeoutImportRepository.get(importId);
    return mapTakeoutImport(updated ?? row);
  }

  async getById(auth: AuthDto, id: string): Promise<TakeoutImportResponseDto> {
    await this.requireAccess({
      auth,
      permission: Permission.Upload,
      ids: [id],
    });
    const row = await this.takeoutImportRepository.get(id);
    if (!row || row.ownerId !== auth.user.id) {
      throw new BadRequestException('Takeout import not found');
    }
    return mapTakeoutImport(row);
  }

  async getByOwner(auth: AuthDto): Promise<TakeoutImportResponseDto[]> {
    const rows = await this.takeoutImportRepository.searchByOwner({
      ownerId: auth.user.id,
    });
    return rows.map(mapTakeoutImport);
  }

  async cancel(auth: AuthDto, id: string): Promise<TakeoutImportResponseDto> {
    const row = await this.takeoutImportRepository.get(id);
    if (!row || row.ownerId !== auth.user.id) {
      throw new BadRequestException('Takeout import not found');
    }

    if (
      row.status === TakeoutImportStatus.Downloading ||
      row.status === TakeoutImportStatus.Importing ||
      row.status === TakeoutImportStatus.WaitingForSession
    ) {
      await this.takeoutImportRepository.updateStatus(id, TakeoutImportStatus.Cancelled);
    }

    // Clean up staging
    const staging = row.stagingPath;
    try {
      if (existsSync(staging)) {
        for (const file of readdirSync(staging)) {
          unlinkSync(join(staging, file));
        }
        unlinkSync(staging);
      }
    } catch {
      // best effort
    }

    // Clear Redis secret
    const redis = await this.getRedis();
    await redis.del(this.secretKey(id));

    this.logger.log(`Cancelled takeout import ${id}`);
    const updated = await this.takeoutImportRepository.get(id);
    return mapTakeoutImport(updated ?? row);
  }

  /* ==================== Background job handlers ==================== */

  @OnJob({ name: JobName.TakeoutDownload, queue: QueueName.Takeout })
  async takeoutDownload(job: ITakeoutDownloadJob): Promise<JobStatus> {
    const { importId, partIndex } = job;
    this.logger.log(`TakeoutDownload job for import ${importId} part ${partIndex}`);

    const row = await this.takeoutImportRepository.get(importId);
    if (!row) {
      this.logger.error(`Takeout import ${importId} not found`);
      return JobStatus.Failed;
    }

    // Retrieve session secret from Redis
    const redis = await this.getRedis();
    const secretRaw = await redis.get(this.secretKey(importId));
    if (!secretRaw) {
      await this.takeoutImportRepository.updateStatus(
        importId,
        TakeoutImportStatus.WaitingForSession,
      );
      return JobStatus.Success;
    }

    let secret: { url: string; headers: Record<string, string>; cookie: string | null };
    try {
      secret = JSON.parse(secretRaw);
    } catch {
      await this.takeoutImportRepository.updateStatus(
        importId,
        TakeoutImportStatus.WaitingForSession,
      );
      return JobStatus.Success;
    }

    // Refresh sliding TTL
    await redis.set(this.secretKey(importId), secretRaw, 'PX', SECRET_TTL_MS);

    // Determine the URL for this part
    let partUrl = secret.url;
    const partInfo = extractPartInfo(secret.url);
    if (partInfo && partIndex !== partInfo.partIndex) {
      const derived = derivePartUrl(secret.url, partIndex);
      if (derived) {
        partUrl = derived;
      }
    }

    const partDir = this.importStagingPath(importId);
    const partFilename = `part-${String(partIndex).padStart(3, '0')}.zip`;
    const partPath = join(partDir, partFilename);
    const tmpPath = `${partPath}.part`;

    // Resume support: check existing partial download
    let startByte = 0;
    if (existsSync(tmpPath)) {
      startByte = statSync(tmpPath).size;
    }
    if (existsSync(partPath)) {
      await this.markPartDone(row, partIndex, partFilename, statSync(partPath).size);
      return this.advance(importId, partIndex);
    }

    const maxAttempts = 5;
    let attempt = 0;
    let lastError: string | null = null;

    while (attempt < maxAttempts) {
      attempt++;
      try {
        const status = await downloadPart(
          partUrl,
          secret.headers,
          tmpPath,
          startByte,
          { connectTimeoutMs: 15_000, idleTimeoutMs: 60_000 },
        );

        if (status === 'session_expired') {
          await this.takeoutImportRepository.updateStatus(
            importId,
            TakeoutImportStatus.WaitingForSession,
          );
          this.logger.log(`Session expired at import ${importId} part ${partIndex}`);
          return JobStatus.Success;
        }

        if (status === 'range_ignored') {
          if (existsSync(tmpPath)) {
            unlinkSync(tmpPath);
          }
          startByte = 0;
          continue;
        }

        if (status === 'ok') {
          const valid = await validateZip(tmpPath);
          if (!valid) {
            throw new Error('Downloaded part is not a valid ZIP file');
          }

          try {
            if (existsSync(partPath)) {
              unlinkSync(partPath);
            }
            await copyFile(tmpPath, partPath);
            unlinkSync(tmpPath);
          } catch {
            // ignore rename errors
          }

          await this.markPartDone(row, partIndex, partFilename, statSync(partPath).size);
          return this.advance(importId, partIndex);
        }

        lastError = status;
      } catch (error) {
        lastError = sanitizeError(error).message;
      }

      const backoffMs = Math.min(2000 * Math.pow(2, attempt - 1), 60_000);
      await sleep(backoffMs + Math.floor(Math.random() * 1000));
    }

    const parts = [...(row.parts ?? [])];
    const idx = parts.findIndex((p: any) => p.index === partIndex);
    if (idx !== -1) {
      parts[idx] = { ...parts[idx], attempts, lastError, state: 'failed' };
    }
    await this.takeoutImportRepository.updateParts(importId, parts);
    await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Failed);
    this.logger.error(`Takeout download failed for import ${importId} part ${partIndex}: ${lastError}`);
    return JobStatus.Failed;
  }

  @OnJob({ name: JobName.TakeoutImport, queue: QueueName.Takeout })
  async takeoutImport(job: ITakeoutImportJob): Promise<JobStatus> {
    const { importId } = job;
    this.logger.log(`TakeoutImport job for import ${importId}`);

    const row = await this.takeoutImportRepository.get(importId);
    if (!row) {
      this.logger.error(`Takeout import ${importId} not found`);
      return JobStatus.Failed;
    }

    await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Importing);

    // Create a temporary API key with minimal permissions
    const token = this.cryptoRepository.randomBytesAsText(32);
    const hashed = this.cryptoRepository.hashSha256(token);
    const apiKeyName = `takeout-import-${importId}`;

    const keyEntity = await this.apiKeyRepository.create({
      key: hashed,
      name: apiKeyName,
      userId: row.ownerId,
      permissions: TAKEOUT_API_KEY_PERMISSIONS,
    });

    const apiKeyId = keyEntity.id;

    await this.takeoutImportRepository.updateApiKeyId(importId, apiKeyId);

    try {
      // Collect staged ZIPs
      const staging = row.stagingPath;
      const zips: string[] = [];
      if (existsSync(staging)) {
        for (const file of readdirSync(staging)) {
          if (file.endsWith('.zip')) {
            zips.push(join(staging, file));
          }
        }
      }
      zips.sort();

      // Build immich-go arguments
      const config = await this.getResolvedConfig({ withCache: false });
      const serverUrl = config.config.server?.externalDomain ?? 'http://localhost:2283';

      const options = (row.options as Record<string, unknown> | null) ?? {};
      const args: string[] = [
        'upload',
        'from-google-photos',
        '--server',
        serverUrl,
        '--no-ui',
        ...zips,
      ];

      if (options.createAlbums !== false) args.push('--sync-albums');
      if (options.stackBurst) args.push('--manage-burst', 'Stack');
      if (options.stackRawJpeg) args.push('--manage-raw-jpeg', 'StackCoverRaw');
      if (options.importArchived !== false) args.push('--include-archived');
      if (options.importPartner) args.push('--include-partner');
      if (options.dryRun) args.push('--dry-run');

      // Spawn immich-go with API key via environment variable (not CLI args)
      const env = { ...process.env, IMMICH_GO_UPLOAD_API_KEY: token };

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];

      const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
        (resolve, reject) => {
          const proc = execFile(
            'immich-go',
            args,
            { env, maxBuffer: 50 * 1024 * 1024 },
            (err, stdout, stderr) => {
              if (err) {
                resolve({ code: err.code ? null : 1, stdout: stdout ?? '', stderr: stderr ?? '' });
              } else {
                resolve({ code: 0, stdout: stdout ?? '', stderr: stderr ?? '' });
              }
            },
          );

          proc.stdout?.on('data', (chunk: Buffer) => {
            stdoutChunks.push(chunk);
            this.parseProgress(importId, row.ownerId, chunk.toString());
          });
          proc.stderr?.on('data', (chunk: Buffer) => {
            stderrChunks.push(chunk);
          });
        },
      );

      const stdout = result.stdout ?? '';
      const stderr = result.stderr ?? '';

      this.logger.log(`immich-go stdout: ${sanitizeLog(stdout.slice(0, 2000))}`);
      if (stderr) {
        this.logger.warn(`immich-go stderr: ${sanitizeLog(stderr.slice(0, 2000))}`);
      }

      const stats = this.parseFinalStats(stdout);
      await this.takeoutImportRepository.updateStats(importId, stats);

      if (result.code === 0) {
        await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Completed);
        this.logger.log(`Takeout import ${importId} completed`);
        return JobStatus.Success;
      }

      await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Failed);
      await this.takeoutImportRepository.updateError(
        importId,
        'import_failed',
        `immich-go exited with code ${result.code}`,
      );
      return JobStatus.Failed;
    } finally {
      // Always revoke the temp API key and clear the secret
      try {
        await this.apiKeyRepository.delete(row.ownerId, apiKeyId);
      } catch {
        // best effort
      }
      const redis = await this.getRedis();
      await redis.del(this.secretKey(importId));
    }
  }

  /* ==================== Private helpers ==================== */

  private async advance(importId: string, currentPartIndex: number): Promise<JobStatus> {
    const row = await this.takeoutImportRepository.get(importId);
    if (!row) {
      return JobStatus.Failed;
    }

    const parts = (row.parts ?? []) as any[];
    const nextPart = parts.find((p) => p.state === 'pending');

    if (!nextPart) {
      const allValid = parts.every((p) => p.state === 'done');
      if (!allValid || parts.length !== row.partsTotal) {
        await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Failed);
        return JobStatus.Failed;
      }
      await this.takeoutImportRepository.updateStatus(importId, TakeoutImportStatus.Importing);
      await this.jobRepository.queue({
        name: JobName.TakeoutImport,
        data: { importId },
      });
      return JobStatus.Success;
    }

    await this.jobRepository.queue({
      name: JobName.TakeoutDownload,
      data: { importId, partIndex: nextPart.index },
    });
    return JobStatus.Success;
  }

  private async markPartDone(
    row: { id: string; parts: any[]; partsTotal: number },
    partIndex: number,
    filename: string,
    bytesDone: number,
  ): Promise<void> {
    const parts = [...(row.parts ?? [])];
    const idx = parts.findIndex((p) => p.index === partIndex);
    if (idx !== -1) {
      parts[idx] = { ...parts[idx], state: 'done', filename, bytesDone, lastError: null };
    }
    await this.takeoutImportRepository.updateParts(row.id, parts);
  }

  private parseProgress(importId: string, ownerId: string, line: string): void {
    const match = line.match(/Uploaded\s+(\d+)/);
    if (match) {
      const uploaded = parseInt(match[1], 10);
      this.logger.debug(`Takeout import ${importId} progress: uploaded=${uploaded}`);
      this.websocketRepository.clientSend('takeout_import_progress', ownerId, {
        importId,
        uploaded,
      });
    }
  }

  private parseFinalStats(stdout: string): Record<string, unknown> {
    const stats: Record<string, unknown> = {
      uploaded: 0,
      duplicates: 0,
      albumsCreated: 0,
      unmatched: 0,
      errors: 0,
    };

    const uploadedMatch = stdout.match(/Uploaded\s+(\d+)/);
    if (uploadedMatch) {
      stats.uploaded = parseInt(uploadedMatch[1], 10);
    }

    const errorMatch = stdout.match(/Upload errors:\s+(\d+)/);
    if (errorMatch) {
      stats.errors = parseInt(errorMatch[1], 10);
    }

    return stats;
  }
}

/* ==================== Standalone helpers ==================== */

async function downloadPart(
  url: string,
  headers: Record<string, string>,
  destPath: string,
  startByte: number,
  timeouts: { connectTimeoutMs: number; idleTimeoutMs: number },
): Promise<'ok' | 'session_expired' | 'range_ignored' | string> {
  const reqHeaders: Record<string, string> = { ...headers };
  if (startByte > 0) {
    reqHeaders['Range'] = `bytes=${startByte}-`;
  }

  const controller = new AbortController();
  const connectTimer = setTimeout(() => controller.abort(), timeouts.connectTimeoutMs);

  try {
    const response = await fetch(url, {
      headers: reqHeaders,
      signal: controller.signal,
      redirect: 'manual',
    });

    clearTimeout(connectTimer);

    if (response.status === 401 || response.status === 403) {
      return 'session_expired';
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location') ?? '';
      if (/accounts\.google|signin|login/.test(location)) {
        return 'session_expired';
      }
    }

    if (startByte > 0 && response.status === 200) {
      return 'range_ignored';
    }

    if (response.status !== 200 && response.status !== 206) {
      return `unexpected_status_${response.status}`;
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (
      contentType &&
      !contentType.includes('zip') &&
      !contentType.includes('octet-stream') &&
      !contentType.includes('application/')
    ) {
      return 'session_expired';
    }

    const file = createWriteStream(destPath, startByte > 0);
    const body = response.body as any;
    if (!body) {
      await file.close();
      return 'no_body';
    }

    const reader = body.getReader();
    let idleTimer = setTimeout(() => controller.abort(), timeouts.idleTimeoutMs);

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          file.write(value);
          clearTimeout(idleTimer);
          idleTimer = setTimeout(() => controller.abort(), timeouts.idleTimeoutMs);
        }
      }
    } finally {
      clearTimeout(idleTimer);
      await file.close();
      reader.releaseLock();
    }

    return 'ok';
  } catch (error) {
    clearTimeout(connectTimer);
    if ((error as Error)?.name === 'AbortError') {
      return 'timeout';
    }
    return sanitizeError(error).message;
  }
}

function createWriteStream(
  path: string,
  append: boolean,
): { write: (chunk: Buffer) => void; close: () => Promise<void> } {
  const fs = require('node:fs');
  const flags = append ? 'a' : 'w';
  const fd = fs.openSync(path, flags);
  return {
    write: (chunk: Buffer) => {
      fs.writeSync(fd, chunk);
    },
    close: () => {
      return new Promise((resolve, reject) => {
        fs.close(fd, (err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

async function validateZip(filePath: string): Promise<boolean> {
  try {
    const fs = require('node:fs');
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0);
    if (!header.equals(ZIP_SIGNATURE)) {
      fs.closeSync(fd);
      return false;
    }
    const size = fs.fstatSync(fd).size;
    if (size < 22) {
      fs.closeSync(fd);
      return false;
    }
    const eocd = Buffer.alloc(22);
    fs.readSync(fd, eocd, 0, 22, size - 22);
    if (eocd[0] === 0x50 && eocd[1] === 0x4b && eocd[2] === 0x05 && eocd[3] === 0x06) {
      fs.closeSync(fd);
      return true;
    }
    fs.closeSync(fd);
    return false;
  } catch {
    return false;
  }
}

function copyFile(src: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const fs = require('node:fs');
    const is = fs.createReadStream(src);
    const os = fs.createWriteStream(dest);
    is.on('error', reject);
    os.on('error', reject);
    os.on('finish', resolve);
    is.pipe(os);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
