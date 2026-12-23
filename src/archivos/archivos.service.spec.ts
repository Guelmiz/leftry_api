import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ArchivosService } from './archivos.service';
import { ALMACENAMIENTO } from './almacenamiento/almacenamiento.interface';

/** Primeros bytes reales de cada formato */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(10)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(20)]);

const archivo = (buffer: Buffer, mimetype = 'image/jpeg', size = buffer.length) => ({
  buffer,
  mimetype,
  size,
  originalname: 'foto.jpg',
});

describe('ArchivosService', () => {
  let service: ArchivosService;
  const almacenamientoMock = { guardar: jest.fn(), eliminar: jest.fn() };
  const configMock = { get: jest.fn().mockReturnValue('5') };

  beforeEach(async () => {
    jest.clearAllMocks();
    almacenamientoMock.guardar.mockResolvedValue({
      url: 'http://127.0.0.1:3000/uploads/productos/abc.jpg',
      clave: 'productos/abc.jpg',
    });

    const module = await Test.createTestingModule({
      providers: [
        ArchivosService,
        { provide: ALMACENAMIENTO, useValue: almacenamientoMock },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();
    service = module.get(ArchivosService);
  });

  it('sube una imagen válida a la carpeta indicada y devuelve su URL', async () => {
    const r = await service.subirImagen(archivo(JPEG), 'productos', 'ENCARGADO');

    expect(almacenamientoMock.guardar).toHaveBeenCalledWith(
      { buffer: JPEG, extension: 'jpg', mimetype: 'image/jpeg' },
      'productos',
    );
    expect(r).toEqual({
      url: 'http://127.0.0.1:3000/uploads/productos/abc.jpg',
      clave: 'productos/abc.jpg',
      carpeta: 'productos',
      tipo: 'image/jpeg',
      tamano_bytes: JPEG.length,
    });
  });

  it('reconoce PNG y WebP por su contenido', async () => {
    await service.subirImagen(archivo(PNG, 'image/png'), 'resenas', 'CONSUMIDOR');
    await service.subirImagen(archivo(WEBP, 'image/webp'), 'resenas', 'CONSUMIDOR');

    expect(almacenamientoMock.guardar.mock.calls[0][0].extension).toBe('png');
    expect(almacenamientoMock.guardar.mock.calls[1][0].extension).toBe('webp');
  });

  it('rechaza un archivo que no es imagen aunque diga serlo (firma binaria)', async () => {
    await expect(service.subirImagen(archivo(PDF, 'image/jpeg'), 'productos', 'ENCARGADO')).rejects.toThrow(
      UnsupportedMediaTypeException,
    );
    expect(almacenamientoMock.guardar).not.toHaveBeenCalled();
  });

  it('rechaza imágenes que superan el tamaño máximo', async () => {
    await expect(
      service.subirImagen(archivo(JPEG, 'image/jpeg', 6 * 1024 * 1024), 'productos', 'ENCARGADO'),
    ).rejects.toThrow(PayloadTooLargeException);
  });

  it('exige un archivo y una carpeta válida', async () => {
    await expect(service.subirImagen(undefined as any, 'productos', 'ENCARGADO')).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.subirImagen(archivo(JPEG), 'documentos', 'ENCARGADO')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('cada carpeta solo admite los roles que la usan', async () => {
    await expect(service.subirImagen(archivo(JPEG), 'logos', 'CONSUMIDOR')).rejects.toThrow(ForbiddenException);
    await expect(service.subirImagen(archivo(JPEG), 'resenas', 'ENCARGADO')).rejects.toThrow(ForbiddenException);
    expect(almacenamientoMock.guardar).not.toHaveBeenCalled();
  });
});