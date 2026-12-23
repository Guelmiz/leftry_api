import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlmacenamientoLocal } from './almacenamiento-local';

describe('AlmacenamientoLocal', () => {
  let directorio: string;
  let almacenamiento: AlmacenamientoLocal;

  beforeEach(async () => {
    directorio = await mkdtemp(join(tmpdir(), 'leftry-uploads-'));
    const config: any = {
      get: (clave: string) => ({ UPLOADS_DIR: directorio, PUBLIC_URL: 'http://127.0.0.1:3000/' })[clave],
    };
    almacenamiento = new AlmacenamientoLocal(config);
  });

  afterEach(async () => {
    await rm(directorio, { recursive: true, force: true });
  });

  it('guarda el archivo con un nombre UUID y devuelve su URL pública', async () => {
    const r = await almacenamiento.guardar(
      { buffer: Buffer.from('contenido'), extension: 'png', mimetype: 'image/png' },
      'productos',
    );

    expect(r.clave).toMatch(/^productos\/[0-9a-f-]{36}\.png$/);
    expect(r.url).toBe(`http://127.0.0.1:3000/uploads/${r.clave}`);
    expect((await readFile(join(directorio, r.clave))).toString()).toBe('contenido');
  });

  it('elimina un archivo guardado y no falla si ya no existe', async () => {
    const r = await almacenamiento.guardar(
      { buffer: Buffer.from('x'), extension: 'jpg', mimetype: 'image/jpeg' },
      'logos',
    );

    await almacenamiento.eliminar(r.clave);
    await expect(stat(join(directorio, r.clave))).rejects.toThrow();

    await expect(almacenamiento.eliminar(r.clave)).resolves.toBeUndefined();
  });

  it('no permite eliminar fuera de la carpeta de subidas', async () => {
    await expect(almacenamiento.eliminar('../../etc/passwd')).rejects.toThrow();
  });
});