import { Controller, Get, ParseIntPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CatalogosService } from './catalogos.service';
import { Publico } from '../auth/auth.decorators';

@ApiTags('Catálogos')
@Publico() // los catálogos se consultan sin iniciar sesión (ej. en el formulario de registro)
@Controller('catalogos')
export class CatalogosController {
  constructor(private readonly catalogos: CatalogosService) {}

  @Get('categorias-producto')
  @ApiOperation({ summary: 'Categorías de producto activas' })
  categoriasProducto() {
    return this.catalogos.categoriasProducto();
  }

  @Get('categorias-comercio')
  @ApiOperation({ summary: 'Categorías de comercio activas' })
  categoriasComercio() {
    return this.catalogos.categoriasComercio();
  }

  @Get('departamentos')
  @ApiOperation({ summary: 'Departamentos activos' })
  departamentos() {
    return this.catalogos.departamentos();
  }

  @Get('municipios')
  @ApiOperation({ summary: 'Municipios activos, opcionalmente filtrados por departamento' })
  @ApiQuery({ name: 'departamento', required: false, type: Number, description: 'Id del departamento' })
  municipios(@Query('departamento', new ParseIntPipe({ optional: true })) idDepartamento?: number) {
    return this.catalogos.municipios(idDepartamento);
  }
}