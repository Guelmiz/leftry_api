import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelarReservaDto {
  @ApiPropertyOptional({ example: 'Surgió un imprevisto y no podré llegar' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}