import 'reflect-metadata';
import { plainToInstance, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

/** Variables de entorno de Leftry: la API no arranca si alguna obligatoria falta o es insegura */
class VariablesEntorno {
  @IsString()
  @IsNotEmpty({ message: 'DATABASE_URL es obligatoria' })
  DATABASE_URL: string;

  @IsString()
  @MinLength(32, { message: 'JWT_SECRET debe tener al menos 32 caracteres (genere uno con: openssl rand -base64 48)' })
  JWT_SECRET: string;

  @Type(() => Number)
  @IsInt()
  @Min(60)
  JWT_EXPIRES_IN: number = 900;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsUrl({ require_tld: false }, { message: 'FRONTEND_URL es obligatoria y debe ser una URL' })
  FRONTEND_URL: string;

  @IsOptional()
  @IsUrl({ require_tld: false }, { message: 'PUBLIC_URL debe ser una URL' })
  PUBLIC_URL?: string;

  @Type(() => Number)
  @Min(0)
  @Max(100)
  COMISION_PORCENTAJE: number = 10;

  // ---------------------------------------------------------------- Imágenes
  @IsIn(['local', 'cloudinary'])
  ALMACENAMIENTO: string = 'local';

  @Type(() => Number)
  @Min(1)
  @Max(20)
  MAX_IMAGEN_MB: number = 5;

  @ValidateIf((o) => o.ALMACENAMIENTO === 'cloudinary')
  @IsNotEmpty({ message: 'CLOUDINARY_CLOUD_NAME es obligatoria con ALMACENAMIENTO=cloudinary' })
  CLOUDINARY_CLOUD_NAME?: string;

  @ValidateIf((o) => o.ALMACENAMIENTO === 'cloudinary')
  @IsNotEmpty({ message: 'CLOUDINARY_API_KEY es obligatoria con ALMACENAMIENTO=cloudinary' })
  CLOUDINARY_API_KEY?: string;

  @ValidateIf((o) => o.ALMACENAMIENTO === 'cloudinary')
  @IsNotEmpty({ message: 'CLOUDINARY_API_SECRET es obligatoria con ALMACENAMIENTO=cloudinary' })
  CLOUDINARY_API_SECRET?: string;

  // ---------------------------------------------------------------- Correo
  @IsIn(['log', 'smtp'])
  MAIL_TRANSPORTE: string = 'log';

  @ValidateIf((o) => o.MAIL_TRANSPORTE === 'smtp')
  @IsNotEmpty({ message: 'SMTP_HOST es obligatoria con MAIL_TRANSPORTE=smtp' })
  SMTP_HOST?: string;
}

/** Se usa en ConfigModule.forRoot({ validate }) */
export function validarEntorno(config: Record<string, unknown>) {
  const valores = plainToInstance(VariablesEntorno, config);
  const errores = validateSync(valores);

  if (errores.length > 0) {
    const detalle = errores
      .map((e) => `  - ${Object.values(e.constraints ?? {}).join('; ') || e.property}`)
      .join('\n');
    throw new Error(`Configuración inválida en el .env:\n${detalle}`);
  }
  return valores;
}