import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail } from 'class-validator';

export class SolicitarRecuperacionDto {
  @ApiProperty({ example: 'maria.lopez@gmail.com' })
  @IsEmail({}, { message: 'El correo no tiene un formato válido' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  correo: string;
}