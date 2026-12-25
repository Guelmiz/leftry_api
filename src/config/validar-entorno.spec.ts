import { validarEntorno } from './validar-entorno';

const base = {
  DATABASE_URL: 'postgresql://postgres:clave@localhost:5432/leftry_bd?schema=public',
  JWT_SECRET: 'x'.repeat(48),
  FRONTEND_URL: 'http://localhost:3001',
};

describe('validarEntorno', () => {
  it('acepta una configuración válida y aplica los valores por defecto', () => {
    const r = validarEntorno({ ...base, PORT: '4000' });

    expect(r.PORT).toBe(4000);
    expect(r.JWT_EXPIRES_IN).toBe(900);
    expect(r.ALMACENAMIENTO).toBe('local');
    expect(r.MAIL_TRANSPORTE).toBe('log');
  });

  it('exige DATABASE_URL y FRONTEND_URL', () => {
    expect(() => validarEntorno({ JWT_SECRET: base.JWT_SECRET })).toThrow(/DATABASE_URL[\s\S]*FRONTEND_URL|FRONTEND_URL[\s\S]*DATABASE_URL/);
  });

  it('rechaza un JWT_SECRET corto', () => {
    expect(() => validarEntorno({ ...base, JWT_SECRET: 'secreto' })).toThrow('JWT_SECRET');
  });

  it('con ALMACENAMIENTO=cloudinary exige sus tres credenciales', () => {
    expect(() => validarEntorno({ ...base, ALMACENAMIENTO: 'cloudinary', CLOUDINARY_CLOUD_NAME: 'demo' })).toThrow(
      'CLOUDINARY_API_KEY',
    );
  });

  it('con MAIL_TRANSPORTE=smtp exige SMTP_HOST', () => {
    expect(() => validarEntorno({ ...base, MAIL_TRANSPORTE: 'smtp' })).toThrow('SMTP_HOST');
  });
});