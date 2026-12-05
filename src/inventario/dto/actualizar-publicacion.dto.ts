import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsNumber, IsOptional, IsPositive, Min } from 'class-validator';

export class ActualizarPublicacionDto {
  @ApiPropertyOptional({ example: 15, description: 'Nuevo total de unidades (incluye las ya reservadas)' })
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'El stock total mínimo es de 1 unidad' })
  cantidad_total?: number;

  @ApiPropertyOptional({ example: 120 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  precio_original?: number;

  @ApiPropertyOptional({ example: 75 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precio_oferta?: number;

  @ApiPropertyOptional({ example: '2026-12-05T17:00:00-06:00', description: 'Solo si no hay reservas' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  inicio_retiro?: Date;

  @ApiPropertyOptional({ example: '2026-12-05T21:30:00-06:00', description: 'Solo si no hay reservas' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fin_retiro?: Date;
}