import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Min } from 'class-validator';

export class CrearReservaDto {
  @ApiProperty({ description: 'Id de la publicación a reservar' })
  @IsUUID('all', { message: 'La oferta no es válida' })
  id_publicacion: string;

  @ApiProperty({ example: 2, description: 'Unidades a reservar' })
  @IsInt()
  @Min(1, { message: 'Debe reservar al menos 1 unidad' })
  cantidad: number;
}