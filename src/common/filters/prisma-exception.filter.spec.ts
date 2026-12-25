import { Prisma } from '../../generated/prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter';

const errorPrisma = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('detalle interno de la base de datos', {
    code,
    clientVersion: '7',
    meta,
  });

describe('PrismaExceptionFilter', () => {
  const filtro = new PrismaExceptionFilter();
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host: any = { switchToHttp: () => ({ getResponse: () => res }) };

  beforeEach(() => jest.clearAllMocks());

  it('P2002 (valor duplicado) → 409 indicando el campo', () => {
    filtro.catch(errorPrisma('P2002', { target: ['correo'] }), host);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      statusCode: 409,
      message: 'Ya existe un registro con ese valor (correo)',
      error: 'Conflict',
    });
  });

  it('P2025 (registro inexistente) → 404', () => {
    filtro.catch(errorPrisma('P2025'), host);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('P2003 (referencia inválida o en uso) → 409', () => {
    filtro.catch(errorPrisma('P2003'), host);

    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('P2004 (restricción CHECK o trigger) → 400', () => {
    filtro.catch(errorPrisma('P2004'), host);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('un código desconocido → 500 genérico, sin filtrar el detalle interno', () => {
    filtro.catch(errorPrisma('P1017'), host);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('detalle interno');
  });
});