import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const TELEFONO = /^[0-9]{8}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** HU-004: datos editables del comercio (la razón social y el RUC no se editan) */
export class ActualizarComercioDto {
  @ApiPropertyOptional({ example: 'Don Pepe' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nombre_comercio?: string;

  @ApiPropertyOptional({ example: '22785678' })
  @IsOptional()
  @Matches(TELEFONO, { message: 'El teléfono debe tener 8 dígitos' })
  telefono_contacto?: string;

  @ApiPropertyOptional({ example: 'contacto@donpepe.com.ni' })
  @IsOptional()
  @IsEmail()
  @MaxLength(120)
  correo_contacto?: string;

  @ApiPropertyOptional({ example: 'https://cdn.leftry.ni/logos/don-pepe.png' })
  @IsOptional()
  @IsUrl()
  @MaxLength(255)
  logo_url?: string;
}

/** HU-004: datos editables del establecimiento */
export class ActualizarEstablecimientoDto {
  @ApiPropertyOptional({ example: 'Don Pepe Metrocentro' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nombre_establecimiento?: string;

  @ApiPropertyOptional({ example: 'Comida típica nicaragüense en el área de comidas' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  @ApiPropertyOptional({ example: '22785678' })
  @IsOptional()
  @Matches(TELEFONO, { message: 'El teléfono debe tener 8 dígitos' })
  telefono_contacto?: string;

  @ApiPropertyOptional({ example: 'https://cdn.leftry.ni/portadas/metrocentro.jpg' })
  @IsOptional()
  @IsUrl()
  @MaxLength(255)
  portada_url?: string;

  @ApiPropertyOptional({ example: 'Centro Comercial Metrocentro, módulo 12' })
  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  direccion?: string;

  @ApiPropertyOptional({ example: 12.1286 })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitud?: number;

  @ApiPropertyOptional({ example: -86.2655 })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitud?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id_municipio?: number;
}

export class HorarioDiaDto {
  @ApiProperty({ example: 1, description: '0 = domingo … 6 = sábado' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  dia_semana: number;

  @ApiProperty({ example: '11:00' })
  @Matches(HORA, { message: 'hora_apertura debe tener el formato HH:mm' })
  hora_apertura: string;

  @ApiProperty({ example: '21:00' })
  @Matches(HORA, { message: 'hora_cierre debe tener el formato HH:mm' })
  hora_cierre: string;
}

/** HU-004: horario semanal completo; los días que no se envían quedan cerrados */
export class ReemplazarHorariosDto {
  @ApiProperty({ type: [HorarioDiaDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe indicar al menos un día de atención' })
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => HorarioDiaDto)
  horarios: HorarioDiaDto[];
}