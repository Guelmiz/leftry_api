/** Archivo ya validado, listo para guardarse */
export interface ArchivoEntrante {
  buffer: Buffer;
  extension: 'jpg' | 'png' | 'webp';
  mimetype: string;
}

export interface ArchivoGuardado {
  /** URL pública para usar en logo_url, portada_url, fotos, etc. */
  url: string;
  /** Identificador interno para poder eliminarlo después */
  clave: string;
}

/** Contrato común: el resto del sistema no sabe si las imágenes viven en disco o en la nube */
export interface Almacenamiento {
  guardar(archivo: ArchivoEntrante, carpeta: string): Promise<ArchivoGuardado>;
  eliminar(clave: string): Promise<void>;
}

/** Token de inyección: el módulo decide qué implementación usar según ALMACENAMIENTO */
export const ALMACENAMIENTO = Symbol('ALMACENAMIENTO');