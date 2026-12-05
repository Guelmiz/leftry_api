import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsNumber, IsPositive, IsUUID, Min } from 'class-validator';
import { ActualizarPublicacionDto } from './actualizar-publicacion.dto';
export class CrearPublicacionDto {
  @ApiProperty({ description: 'Id del producto del establecimiento' })
  @IsUUID('all', { message: 'El producto no es válido' })
  id_producto: string;

  @ApiProperty({ example: 120, description: 'Precio regular en córdobas' })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El precio original debe tener como máximo 2 decimales' })
  @IsPositive({ message: 'El precio original debe ser mayor a 0' })
  precio_original: number;

  @ApiProperty({ example: 80, description: 'Precio con descuento en córdobas' })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El precio de oferta debe tener como máximo 2 decimales' })
  @Min(0)
  precio_oferta: number;

  @ApiProperty({ example: 10, description: 'Unidades disponibles (mínimo 1)' })
  @IsInt()
  @Min(1, { message: 'El stock mínimo es de 1 unidad' })
  cantidad: number;

  @ApiProperty({ example: '2026-12-05T12:00:00-06:00', description: 'Hora aproximada de preparación' })
  @Type(() => Date)
  @IsDate({ message: 'La fecha de elaboración no es válida' })
  fecha_elaboracion: Date;

  @ApiProperty({ example: '2026-12-05T17:00:00-06:00', description: 'Inicio de la ventana de retiro' })
  @Type(() => Date)
  @IsDate({ message: 'El inicio de la ventana no es válido' })
  inicio_retiro: Date;

  @ApiProperty({ example: '2026-12-05T21:00:00-06:00', description: 'Fin de la ventana de retiro' })
  @Type(() => Date)
  @IsDate({ message: 'El fin de la ventana no es válido' })
  fin_retiro: Date;
}