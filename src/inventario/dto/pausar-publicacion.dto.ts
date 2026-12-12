import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class PausarPublicacionDto {
  @ApiPropertyOptional({ example: 'Se terminó el turno de cocina' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  motivo?: string;
}