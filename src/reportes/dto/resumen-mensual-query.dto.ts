import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';

export class ResumenMensualQueryDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Mes a consultar (AAAA-MM). Por defecto, el mes actual' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'mes debe tener el formato AAAA-MM' })
  mes?: string;
}