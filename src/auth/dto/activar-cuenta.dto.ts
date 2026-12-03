import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ActivarCuentaDto {
  @ApiProperty({ description: 'Token recibido en el enlace del correo de activación' })
  @IsString()
  @IsNotEmpty()
  token: string;
}