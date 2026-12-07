import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID, Matches } from 'class-validator';
import { TE_Pedido } from '../../generated/prisma/enums';

export class ReservasEntrantesQueryDto {
  @ApiPropertyOptional({ example: '2026-12-06', description: 'Día a consultar (por defecto, hoy en Managua)' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha debe tener el formato AAAA-MM-DD' })
  fecha?: string;

  @ApiPropertyOptional({ enum: TE_Pedido, description: 'Ej. PENDIENTE_RETIRO (pendiente de entrega) o ENTREGADA' })
  @IsOptional()
  @IsEnum(TE_Pedido, { message: 'Estado de pedido no válido' })
  estado?: TE_Pedido;

  @ApiPropertyOptional({ description: 'Filtrar por una publicación específica' })
  @IsOptional()
  @IsUUID('all')
  id_publicacion?: string;
}