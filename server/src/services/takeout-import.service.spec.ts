import { TakeoutImportService } from 'src/services/takeout-import.service.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe(TakeoutImportService.name, () => {
  let sut: TakeoutImportService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(TakeoutImportService));
  });

  it('should be defined', () => {
    expect(sut).toBeDefined();
  });
});
