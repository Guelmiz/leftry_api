import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';

export const TIPOS_CATALOGO = ['producto', 'comercio', 'incidencia'] as const;
export type TipoCatalogo = (typeof TIPOS_CATALOGO)[number];

/** HU-022: datos de una categoría; los campos permitidos dependen del tipo de catálogo */
export class CategoriaDto {
  @ApiPropertyOptional({ example: 'Comida rápida' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  nombre_categoria?: string;

  @ApiPropertyOptional({ example: 'Hamburguesas, pizzas y similares', description: 'Solo productos' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  descripcion?: string;

  @ApiPropertyOptional({ example: 'https://cdn.leftry.ni/iconos/comida-rapida.svg', description: 'Solo productos' })
  @IsOptional()
  @IsUrl()
  @MaxLength(255)
  icono_url?: string;

  @ApiPropertyOptional({ enum: ['COMERCIO', 'CONSUMIDOR'], description: 'Solo incidencias' })
  @IsOptional()
  @IsIn(['COMERCIO', 'CONSUMIDOR'])
  origen?: 'COMERCIO' | 'CONSUMIDOR';

  @ApiPropertyOptional({ enum: ['BAJA', 'MEDIA', 'ALTA'], description: 'Solo incidencias' })
  @IsOptional()
  @IsIn(['BAJA', 'MEDIA', 'ALTA'])
  prioridad?: 'BAJA' | 'MEDIA' | 'ALTA';
}

export class CambiarEstadoCategoriaDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  activo: boolean;
}