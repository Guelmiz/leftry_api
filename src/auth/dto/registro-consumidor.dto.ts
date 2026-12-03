import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RegistroConsumidorDto {
  @ApiProperty({ example: 'María José López' })
  @IsString()
  @IsNotEmpty({ message: 'El nombre completo es obligatorio' })
  @MaxLength(150)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  nombre_completo: string;

  @ApiProperty({ example: 'maria.lopez@gmail.com' })
  @IsEmail({}, { message: 'El correo no tiene un formato válido' })
  @MaxLength(120)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  correo: string;

  @ApiProperty({ example: '88887777', description: '8 dígitos, formato local' })
  @Matches(/^[0-9]{8}$/, { message: 'El teléfono debe tener 8 dígitos' })
  telefono: string;

  @ApiProperty({ example: 'Leftry2026', description: 'Mínimo 8 caracteres, con letras y números' })
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, { message: 'La contraseña debe contener letras y números' })
  contrasena: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  @Equals(true, { message: 'Debe aceptar los términos de uso y la política de privacidad' })
  acepta_terminos: boolean;
}