import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, TransformFnParams, Type } from 'class-transformer';
import {
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const recortar = ({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim() : value);
const normalizarCorreo = ({ value }: TransformFnParams) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const normalizarRuc = ({ value }: TransformFnParams) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const FORMATO_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const TELEFONO = /^[0-9]{8}$/;

export class HorarioDto {
  @ApiProperty({ example: 1, description: '0 = domingo … 6 = sábado' })
  @IsInt()
  @Min(0)
  @Max(6)
  dia_semana: number;

  @ApiProperty({ example: '11:00' })
  @Matches(FORMATO_HORA, { message: 'La hora de apertura debe tener el formato HH:mm' })
  hora_apertura: string;

  @ApiProperty({ example: '21:00' })
  @Matches(FORMATO_HORA, { message: 'La hora de cierre debe tener el formato HH:mm' })
  hora_cierre: string;
}

export class RepresentanteDto {
  @ApiProperty({ example: 'Carlos Mendoza' })
  @IsString()
  @IsNotEmpty({ message: 'El nombre del representante es obligatorio' })
  @MaxLength(150)
  @Transform(recortar)
  nombre_completo: string;

  @ApiProperty({ example: 'carlos.mendoza@gmail.com' })
  @IsEmail({}, { message: 'El correo del representante no tiene un formato válido' })
  @MaxLength(120)
  @Transform(normalizarCorreo)
  correo: string;

  @ApiProperty({ example: '88112233' })
  @Matches(TELEFONO, { message: 'El teléfono del representante debe tener 8 dígitos' })
  telefono: string;

  @ApiProperty({ example: 'Leftry2026' })
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, { message: 'La contraseña debe contener letras y números' })
  contrasena: string;
}

export class DatosComercioDto {
  @ApiProperty({ example: 2, description: 'Id de la categoría de comercio (Hotel, Restaurante, Cafetería)' })
  @IsInt()
  id_categoria_comercio: number;

  @ApiProperty({ example: 'Restaurante Don Pepe' })
  @IsString()
  @IsNotEmpty({ message: 'El nombre comercial es obligatorio' })
  @MaxLength(120)
  @Transform(recortar)
  nombre_comercio: string;

  @ApiProperty({ example: 'Inversiones Don Pepe S.A.' })
  @IsString()
  @IsNotEmpty({ message: 'La razón social es obligatoria' })
  @MaxLength(150)
  @Transform(recortar)
  razon_social: string;

  @ApiProperty({ example: 'J0310000012345', description: 'RUC o cédula, sin espacios' })
  @Matches(/^[A-Z0-9-]{14,17}$/, { message: 'El RUC o cédula no tiene un formato válido' })
  @Transform(normalizarRuc)
  ruc: string;

  @ApiProperty({ example: 'contacto@donpepe.com.ni' })
  @IsEmail({}, { message: 'El correo de contacto no tiene un formato válido' })
  @MaxLength(120)
  @Transform(normalizarCorreo)
  correo_contacto: string;

  @ApiProperty({ example: '22781234' })
  @Matches(TELEFONO, { message: 'El teléfono de contacto debe tener 8 dígitos' })
  telefono_contacto: string;
}

export class DatosEstablecimientoDto {
  @ApiProperty({ example: 1, description: 'Id del municipio' })
  @IsInt()
  id_municipio: number;

  @ApiProperty({ example: 'Don Pepe Metrocentro' })
  @IsString()
  @IsNotEmpty({ message: 'El nombre del establecimiento es obligatorio' })
  @MaxLength(120)
  @Transform(recortar)
  nombre_establecimiento: string;

  @ApiPropertyOptional({ example: 'Comida típica nicaragüense y platos a la parrilla' })
  @IsOptional()
  @IsString()
  @Transform(recortar)
  descripcion?: string;

  @ApiProperty({ example: '22785678' })
  @Matches(TELEFONO, { message: 'El teléfono del establecimiento debe tener 8 dígitos' })
  telefono_contacto: string;

  @ApiProperty({ example: 'Centro Comercial Metrocentro, módulo 12' })
  @IsString()
  @IsNotEmpty({ message: 'La dirección es obligatoria' })
  @Transform(recortar)
  direccion: string;

  @ApiProperty({ example: 12.1286 })
  @IsNumber({}, { message: 'La latitud debe ser un número' })
  @Min(-90)
  @Max(90)
  latitud: number;

  @ApiProperty({ example: -86.2655 })
  @IsNumber({}, { message: 'La longitud debe ser un número' })
  @Min(-180)
  @Max(180)
  longitud: number;

  @ApiProperty({ type: [HorarioDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe registrar al menos un horario de atención' })
  @ValidateNested({ each: true })
  @Type(() => HorarioDto)
  horarios: HorarioDto[];
}

export class RegistroComercioDto {
  @ApiProperty({ type: RepresentanteDto })
  @ValidateNested()
  @Type(() => RepresentanteDto)
  representante: RepresentanteDto;

  @ApiProperty({ type: DatosComercioDto })
  @ValidateNested()
  @Type(() => DatosComercioDto)
  comercio: DatosComercioDto;

  @ApiProperty({ type: DatosEstablecimientoDto })
  @ValidateNested()
  @Type(() => DatosEstablecimientoDto)
  establecimiento: DatosEstablecimientoDto;

  @ApiProperty({ example: true })
  @IsBoolean()
  @Equals(true, { message: 'Debe aceptar los términos de uso y la política de privacidad' })
  acepta_terminos: boolean;
}