import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** HU-004: el nombre y el teléfono solo se exigen si hay que crear la cuenta del encargado */
export class AsignarEncargadoDto {
  @ApiProperty({ example: 'jose.martinez@gmail.com' })
  @IsEmail()
  @MaxLength(120)
  correo: string;

  @ApiPropertyOptional({ example: 'José Martínez Ruiz' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  nombre_completo?: string;

  @ApiPropertyOptional({ example: '87654321' })
  @IsOptional()
  @Matches(/^[0-9]{8}$/, { message: 'El teléfono debe tener 8 dígitos' })
  telefono?: string;
}