import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

const ESTADOS_PUBLICACION = ['ACTIVA', 'PAUSADA', 'AGOTADA', 'EXPIRADA', 'SUSPENDIDA', 'CANCELADA'];
const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Filtros del historial de publicaciones del comercio (HU-009) */
export class ListarPublicacionesQueryDto {
  @ApiPropertyOptional({ enum: ESTADOS_PUBLICACION })
  @IsOptional()
  @IsIn(ESTADOS_PUBLICACION)
  estado?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Desde esta fecha de retiro (hora de Managua)' })
  @IsOptional()
  @Matches(FORMATO_FECHA, { message: 'desde debe tener el formato AAAA-MM-DD' })
  desde?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Hasta esta fecha de retiro, inclusive' })
  @IsOptional()
  @Matches(FORMATO_FECHA, { message: 'hasta debe tener el formato AAAA-MM-DD' })
  hasta?: string;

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