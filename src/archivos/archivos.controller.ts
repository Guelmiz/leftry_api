import { Controller, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ArchivosService, CARPETAS_IMAGENES } from './archivos.service';

/** Tope duro de multer (protege la memoria); el límite configurable lo aplica el servicio */
const TOPE_MULTER_BYTES = 10 * 1024 * 1024;

@ApiTags('Archivos')
@ApiBearerAuth()
@Controller('archivos')
export class ArchivosController {
  constructor(private readonly archivos: ArchivosService) {}

  @Post('imagenes')
  @Roles('CONSUMIDOR', 'REPRESENTANTE', 'ENCARGADO')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: TOPE_MULTER_BYTES, files: 1 } }))
  @ApiOperation({ summary: 'Sube una imagen y devuelve su URL para usarla en logos, productos, reseñas, etc.' })
  @ApiConsumes('multipart/form-data')
  @ApiQuery({ name: 'carpeta', enum: Object.keys(CARPETAS_IMAGENES) })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['archivo'],
      properties: { archivo: { type: 'string', format: 'binary' } },
    },
  })
  @ApiCreatedResponse({ description: '{ url, clave, carpeta, tipo, tamano_bytes }' })
  subir(
    @UploadedFile() archivo: { buffer: Buffer; mimetype: string; size: number; originalname: string },
    @Query('carpeta') carpeta: string,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.archivos.subirImagen(archivo, carpeta, usuario.rol);
  }
}