import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MinLength } from 'class-validator';

export class RestablecerContrasenaDto {
  @ApiProperty({ description: 'Token recibido en el enlace del correo de recuperación' })
  @IsString()
  @IsNotEmpty()
  token: string;

  @ApiProperty({ example: 'NuevaClave2026', description: 'Mínimo 8 caracteres, con letras y números' })
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, { message: 'La contraseña debe contener letras y números' })
  nueva_contrasena: string;
}