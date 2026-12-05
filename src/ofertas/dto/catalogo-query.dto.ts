import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class CatalogoQueryDto {
  @ApiPropertyOptional({ example: 12.1286, description: 'Latitud del consumidor' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({ example: -86.2655, description: 'Longitud del consumidor' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({ enum: [1, 3, 5], description: 'Radio de búsqueda en km (por defecto 5)' })
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 3, 5], { message: 'El radio debe ser 1, 3 o 5 km' })
  radio_km?: number;

  @ApiPropertyOptional({ type: [Number], description: 'Ids de categoría separados por coma, ej. 1,3' })
  @IsOptional()
  @Transform(({ value }) => (Array.isArray(value) ? value : String(value).split(',')).map((v) => Number(v)))
  @IsInt({ each: true, message: 'Las categorías deben ser números enteros' })
  categoria?: number[];

  @ApiPropertyOptional({ example: 4, description: 'Calificación mínima del comercio (1 a 5)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(5)
  calificacion_min?: number;
}