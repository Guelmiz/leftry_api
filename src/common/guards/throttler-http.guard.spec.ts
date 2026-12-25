import { ThrottlerHttpGuard } from './throttler-http.guard';

describe('ThrottlerHttpGuard', () => {
  it('no limita los mensajes del WebSocket de tiempo real', async () => {
    const guard = new ThrottlerHttpGuard({} as any, {} as any, {} as any);
    const contextoWs: any = { getType: () => 'ws' };

    await expect(guard.canActivate(contextoWs)).resolves.toBe(true);
  });
});