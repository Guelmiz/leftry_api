import { v2 as cloudinary } from 'cloudinary';
import { ConfigService } from '@nestjs/config';
import { Almacenamiento, ArchivoEntrante, ArchivoGuardado } from './almacenamiento.interface';

/** Producción: las imágenes viven en Cloudinary (CDN) y sobreviven a cualquier redespliegue */
export class AlmacenamientoCloudinary implements Almacenamiento {
  constructor(config: ConfigService) {
    const cloud_name = config.get<string>('CLOUDINARY_CLOUD_NAME');
    const api_key = config.get<string>('CLOUDINARY_API_KEY');
    const api_secret = config.get<string>('CLOUDINARY_API_SECRET');
    if (!cloud_name || !api_key || !api_secret) {
      throw new Error('ALMACENAMIENTO=cloudinary requiere CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET');
    }
    cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
  }

  guardar(archivo: ArchivoEntrante, carpeta: string): Promise<ArchivoGuardado> {
    return new Promise((resolve, reject) => {
      const flujo = cloudinary.uploader.upload_stream(
        { folder: `leftry/${carpeta}`, resource_type: 'image' },
        (error, resultado) => {
          if (error || !resultado) return reject(error ?? new Error('Cloudinary no devolvió resultado'));
          resolve({ url: resultado.secure_url, clave: resultado.public_id });
        },
      );
      flujo.end(archivo.buffer);
    });
  }

  async eliminar(clave: string): Promise<void> {
    await cloudinary.uploader.destroy(clave, { resource_type: 'image' });
  }
}