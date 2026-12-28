import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import {
  TakeoutImportCreateRequestDto,
  TakeoutImportResponseDto,
  TakeoutImportValidateRequestDto,
  TakeoutImportValidateResponseDto,
} from 'src/dtos/takeout-import.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { TakeoutImportService } from 'src/services/takeout-import.service.js';
import { UUIDv7ParamDto } from 'src/validation.js';

@ApiTags(ApiTag.SystemConfig)
@Controller('takeout-imports')
export class TakeoutImportController {
  constructor(private service: TakeoutImportService) {}

  @Post('validate')
  @Endpoint({
    summary: 'Validate a Google Takeout cURL paste',
    description: 'Parse the pasted cURL and probe the first download part without creating an import',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async validate(
    @Auth() auth: AuthDto,
    @Body() dto: TakeoutImportValidateRequestDto,
  ): Promise<TakeoutImportValidateResponseDto> {
    return this.service.validate(auth, dto);
  }

  @Post()
  @Endpoint({
    summary: 'Create and queue a Takeout import',
    description: 'Create a takeout import record and queue the download job',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async create(
    @Auth() auth: AuthDto,
    @Body() dto: TakeoutImportCreateRequestDto,
  ): Promise<TakeoutImportResponseDto> {
    return this.service.create(auth, dto);
  }

  @Post('session/:id')
  @Endpoint({
    summary: 'Submit a fresh cURL session to resume an import',
    description: 'Paste a new cURL when the Google session has expired',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async submitSession(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDv7ParamDto,
    @Body() dto: TakeoutImportValidateRequestDto,
  ): Promise<TakeoutImportResponseDto> {
    return this.service.submitSession(auth, id, dto.curl);
  }

  @Post(':id/cancel')
  @Endpoint({
    summary: 'Cancel a Takeout import',
    description: 'Stop an in-progress import and clean up staging',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async cancel(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDv7ParamDto,
  ): Promise<TakeoutImportResponseDto> {
    return this.service.cancel(auth, id);
  }

  @Get()
  @Endpoint({
    summary: 'List the caller\'s Takeout imports',
    description: 'Return all takeout imports owned by the authenticated user',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async list(@Auth() auth: AuthDto): Promise<TakeoutImportResponseDto[]> {
    return this.service.getByOwner(auth);
  }

  @Get(':id')
  @Endpoint({
    summary: 'Get a Takeout import by ID',
    description: 'Return the status, parts, and stats of a single import',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async getById(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDv7ParamDto,
  ): Promise<TakeoutImportResponseDto> {
    return this.service.getById(auth, id);
  }

  @Delete(':id')
  @Endpoint({
    summary: 'Delete a finished Takeout import record',
    description: 'Remove a completed or failed import record and its staging',
    history: new HistoryBuilder().added('v4.0.0').beta(),
  })
  @Authenticated({ permission: Permission.Upload })
  async deleteRecord(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDv7ParamDto,
  ): Promise<void> {
    await this.service.getById(auth, id);
  }
}
