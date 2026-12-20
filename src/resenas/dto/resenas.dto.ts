import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUrl, Max, MaxLength, Min, MinLength, IsIn } from 'class-validator';

/** HU-024: crea o reemplaza la reseña del consumidor */
export class GuardarResenaDto {
  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  calificacion: number;

  @ApiPropertyOptional({ example: 'Excelente pan de coco, muy fresco y bien empacado.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comentario?: string;

  @ApiPropertyOptional({ type: [String], example: ['https://cdn.leftry.ni/resenas/foto-1.jpg'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3, { message: 'Se permiten como máximo 3 fotos' })
  @IsUrl({}, { each: true })
  @MaxLength(255, { each: true })
  fotos?: string[];
}

/** HU-024: respuesta del local a una reseña */
export class ResponderResenaDto {
  @ApiProperty({ example: '¡Gracias por tu visita, María! Te esperamos pronto.' })
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  respuesta: string;
}

export class ListarResenasQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  por_pagina?: number;
}

export const MOTIVOS_REPORTE = ['LENGUAJE_OFENSIVO', 'INFORMACION_FALSA', 'CONTENIDO_NO_RELACIONADO'] as const;
export const DECISIONES_MODERACION = ['OCULTAR', 'MANTENER', 'RESTAURAR'] as const;

/** HU-025: reporte de una reseña */
export class ReportarResenaDto {
  @ApiProperty({ enum: MOTIVOS_REPORTE })
  @IsIn(MOTIVOS_REPORTE)
  motivo: (typeof MOTIVOS_REPORTE)[number];

  @ApiPropertyOptional({ example: 'Usa insultos contra el personal del local.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  descripcion?: string;
}

/** HU-025: decisión del administrador sobre una reseña */
export class ModerarResenaDto {
  @ApiProperty({ enum: DECISIONES_MODERACION })
  @IsIn(DECISIONES_MODERACION)
  decision: (typeof DECISIONES_MODERACION)[number];

  @ApiPropertyOptional({ example: 'Contiene lenguaje ofensivo hacia el personal.', description: 'Obligatorio para OCULTAR' })
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  motivo?: string;
}