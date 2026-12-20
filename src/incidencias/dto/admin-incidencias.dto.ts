import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export const RESULTADOS_INCIDENCIA = ['SIN_PENALIZACION', 'PENALIZAR_COMERCIO', 'PENALIZAR_CONSUMIDOR'] as const;

/** HU-023: bandeja del administrador (por defecto, solo las activas) */
export class ListarIncidenciasAdminQueryDto {
  @ApiPropertyOptional({ enum: ['ABIERTA', 'EN_REVISION', 'CERRADA'] })
  @IsOptional()
  @IsIn(['ABIERTA', 'EN_REVISION', 'CERRADA'])
  estado?: string;

  @ApiPropertyOptional({ enum: ['BAJA', 'MEDIA', 'ALTA'] })
  @IsOptional()
  @IsIn(['BAJA', 'MEDIA', 'ALTA'])
  prioridad?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  por_pagina?: number;
}

/** HU-023: resolución de una incidencia */
export class ResolverIncidenciaDto {
  @ApiProperty({ enum: RESULTADOS_INCIDENCIA })
  @IsIn(RESULTADOS_INCIDENCIA)
  resultado: (typeof RESULTADOS_INCIDENCIA)[number];

  @ApiProperty({ example: 'Se verificó la foto de evidencia: el producto estaba en mal estado.' })
  @IsString()
  @MinLength(10, { message: 'Las notas de auditoría deben tener al menos 10 caracteres' })
  @MaxLength(2000)
  notas_auditoria: string;
}