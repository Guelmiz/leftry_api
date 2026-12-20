import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUrl, IsUUID, MaxLength, Min, MinLength } from 'class-validator';

/** HU-020: reporte de una incidencia sobre un pedido */
export class ReportarIncidenciaDto {
  @ApiProperty({ example: '6f1c2a9e-3b7d-4e21-9a55-1d0c8b7e4f10' })
  @IsUUID()
  id_pedido: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id_categoria_incidencia: number;

  @ApiProperty({ example: 'El pan de coco estaba duro y con mal olor al abrir el empaque.' })
  @IsString()
  @MinLength(10, { message: 'Describa la incidencia con al menos 10 caracteres' })
  @MaxLength(1000)
  descripcion: string;

  @ApiPropertyOptional({ example: 'https://cdn.leftry.ni/evidencias/foto-123.jpg' })
  @IsOptional()
  @IsUrl()
  @MaxLength(255)
  evidencia_url?: string;
}