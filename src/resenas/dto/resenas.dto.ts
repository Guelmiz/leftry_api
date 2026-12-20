import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUrl, Max, MaxLength, Min, MinLength } from 'class-validator';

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