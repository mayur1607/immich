import request from 'supertest';
import { TakeoutImportController } from 'src/controllers/takeout-import.controller.js';
import { TakeoutImportService } from 'src/services/takeout-import.service.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(TakeoutImportController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(TakeoutImportService);

  beforeAll(async () => {
    ctx = await controllerSetup(TakeoutImportController, [
      { provide: TakeoutImportService, useValue: service },
    ]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('POST /takeout-imports/validate', () => {
    it('should require a valid body', async () => {
      const { status } = await request(ctx.getHttpServer()).post('/takeout-imports/validate').send({});
      expect(status).toBe(400);
    });
  });

  describe('POST /takeout-imports', () => {
    it('should require a valid body', async () => {
      const { status } = await request(ctx.getHttpServer()).post('/takeout-imports').send({});
      expect(status).toBe(400);
    });
  });

  describe('POST /takeout-imports/session/:id', () => {
    it('should require a valid uuid', async () => {
      const { status } = await request(ctx.getHttpServer())
        .post('/takeout-imports/session/123')
        .send({ curl: 'curl ...' });
      expect(status).toBe(400);
    });
  });

  describe('POST /takeout-imports/:id/cancel', () => {
    it('should require a valid uuid', async () => {
      const { status } = await request(ctx.getHttpServer()).post('/takeout-imports/123/cancel');
      expect(status).toBe(400);
    });
  });

  describe('DELETE /takeout-imports/:id', () => {
    it('should require a valid uuid', async () => {
      const { status } = await request(ctx.getHttpServer()).delete('/takeout-imports/123');
      expect(status).toBe(400);
    });
  });
});
