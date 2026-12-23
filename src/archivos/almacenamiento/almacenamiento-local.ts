import { mkdir, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve, sep } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { Almacenamiento, ArchivoEntrante, ArchivoGuardado } from './almacenamiento.interface';

/** Desarrollo: guarda las imágenes en disco; NestJS las sirve en /uploads/… */
export class AlmacenamientoLocal implements Almacenamiento {
  private readonly base: string;
  private readonly urlPublica: string;

  constructor(config: ConfigService) {
    this.base = resolve(config.get<string>('UPLOADS_DIR') ?? 'uploads');
    this.urlPublica = (config.get<string>('PUBLIC_URL') ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
  }

  async guardar(archivo: ArchivoEntrante, carpeta: string): Promise<ArchivoGuardado> {
    const nombre = `${randomUUID()}.${archivo.extension}`;
    const clave = `${carpeta}/${nombre}`;

    await mkdir(join(this.base, carpeta), { recursive: true });
    await writeFile(join(this.base, carpeta, nombre), archivo.buffer);

    return { clave, url: `${this.urlPublica}/uploads/${clave}` };
  }

  async eliminar(clave: string): Promise<void> {
    const ruta = resolve(this.base, clave);
    // Protección contra rutas como "../../": solo se borra dentro de la carpeta de subidas
    if (!ruta.startsWith(this.base + sep)) {
      throw new Error('Ruta de archivo no permitida');
    }
    await rm(ruta, { force: true });
  }
}