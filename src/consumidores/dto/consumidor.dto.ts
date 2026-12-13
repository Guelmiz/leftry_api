import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** HU-005: conjunto completo de categorías preferidas (vacío = sin preferencias) */
export class PreferenciasDto {
  @ApiProperty({ example: [1, 2, 6], type: [Number] })
  @IsArray()
  @ArrayMaxSize(50)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  categorias: number[];
}

/** HU-005: datos personales editables (el correo no se edita aquí) */
export class ActualizarPerfilConsumidorDto {
  @ApiPropertyOptional({ example: 'María José López Pérez' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  nombre_completo?: string;

  @ApiPropertyOptional({ example: '88887777' })
  @IsOptional()
  @Matches(/^[0-9]{8}$/, { message: 'El teléfono debe tener 8 dígitos' })
  telefono?: string;

  @ApiPropertyOptional({ example: '1998-05-14' })
  @IsOptional()
  @IsDateString({ strict: true }, { message: 'fecha_nac debe tener el formato AAAA-MM-DD' })
  fecha_nac?: string;

  @ApiPropertyOptional({ example: 'Del Colonial Los Robles 2 c. al sur' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  direccion_referencia?: string;
}   