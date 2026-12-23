import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ALMACENAMIENTO } from './almacenamiento/almacenamiento.interface';
import type { Almacenamiento, ArchivoEntrante } from './almacenamiento/almacenamiento.interface';

/** Carpetas válidas y roles que pueden subir a cada una */
export const CARPETAS_IMAGENES: Record<string, string[]> = {
  logos: ['REPRESENTANTE'],
  portadas: ['REPRESENTANTE', 'ENCARGADO'],
  productos: ['REPRESENTANTE', 'ENCARGADO'],
  evidencias: ['CONSUMIDOR', 'REPRESENTANTE', 'ENCARGADO'],
  resenas: ['CONSUMIDOR'],
};

interface ArchivoSubido {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname: string;
}

/** Identifica el formato real por su firma binaria (no por la extensión ni el mimetype declarado) */
export function detectarImagen(buffer: Buffer): Pick<ArchivoEntrante, 'extension' | 'mimetype'> | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', mimetype: 'image/jpeg' };
  }
  const firmaPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length >= 8 && firmaPng.every((b, i) => buffer[i] === b)) {
    return { extension: 'png', mimetype: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { extension: 'webp', mimetype: 'image/webp' };
  }
  return null;
}

@Injectable()
export class ArchivosService {
  private readonly maxBytes: number;

  constructor(
    @Inject(ALMACENAMIENTO) private readonly almacenamiento: Almacenamiento,
    config: ConfigService,
  ) {
    this.maxBytes = Number(config.get<string>('MAX_IMAGEN_MB') ?? 5) * 1024 * 1024;
  }

  async subirImagen(archivo: ArchivoSubido | undefined, carpeta: string, rol: string) {
    if (!archivo?.buffer) {
      throw new BadRequestException('Adjunte una imagen en el campo "archivo"');
    }

    const rolesPermitidos = CARPETAS_IMAGENES[carpeta];
    if (!rolesPermitidos) {
      throw new BadRequestException(`Carpeta inválida. Use: ${Object.keys(CARPETAS_IMAGENES).join(', ')}`);
    }
    if (!rolesPermitidos.includes(rol)) {
      throw new ForbiddenException(`Su rol no puede subir imágenes a "${carpeta}"`);
    }

    if (archivo.size > this.maxBytes) {
      throw new PayloadTooLargeException(`La imagen supera el máximo de ${this.maxBytes / 1024 / 1024} MB`);
    }

    const formato = detectarImagen(archivo.buffer);
    if (!formato) {
      throw new UnsupportedMediaTypeException('Solo se admiten imágenes JPEG, PNG o WebP');
    }

    const guardado = await this.almacenamiento.guardar({ buffer: archivo.buffer, ...formato }, carpeta);

    return {
      url: guardado.url,
      clave: guardado.clave,
      carpeta,
      tipo: formato.mimetype,
      tamano_bytes: archivo.size,
    };
  }
}