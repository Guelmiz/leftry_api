import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, TransformFnParams } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';
import { TD_Alergeno } from '../../generated/prisma/enums';

const recortar = ({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim() : value);

export class CrearProductoDto {
  @ApiProperty({ example: 2, description: 'Id de la categoría de producto' })
  @IsInt()
  id_categoria_producto: number;

  @ApiProperty({ example: 'Pan de coco' })
  @IsString()
  @IsNotEmpty({ message: 'El título es obligatorio' })
  @MaxLength(120)
  @Transform(recortar)
  titulo: string;

  @ApiPropertyOptional({ example: 'Pan dulce horneado del día' })
  @IsOptional()
  @IsString()
  @Transform(recortar)
  descripcion?: string;

  @ApiPropertyOptional({ example: 'Harina de trigo, coco rallado, mantequilla, azúcar' })
  @IsOptional()
  @IsString()
  @Transform(recortar)
  ingredientes?: string;

  @ApiPropertyOptional({ enum: TD_Alergeno, isArray: true, example: ['GLUTEN', 'LACTEOS'] })
  @IsOptional()
  @IsArray()
  @IsEnum(TD_Alergeno, { each: true, message: 'Alérgeno no válido' })
  alergenos?: TD_Alergeno[];

  @ApiPropertyOptional({ example: 'https://ejemplo.com/pan-de-coco.jpg', description: 'URL de la imagen (temporal)' })
  @IsOptional()
  @IsUrl({}, { message: 'La imagen debe ser una URL válida' })
  @MaxLength(255)
  imagen_url?: string;
}