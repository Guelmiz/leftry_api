import { Test } from '@nestjs/testing';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ComerciosService } from './comercios.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RegistroComercioDto } from './dto/registro-comercio.dto';

describe('ComerciosService', () => {
  let service: ComerciosService;

  const prismaMock: any = {
    usuario: { findUnique: jest.fn() },
        comercio: { findFirst: jest.fn(), create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    categoriaComercio: { findUnique: jest.fn() },
    municipio: { findUnique: jest.fn() },
    persona: { create: jest.fn() },
    establecimiento: { create: jest.fn() },
    tokenVerificacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
     const mailMock = {
    enviarActivacion: jest.fn(),
    enviarComercioAprobado: jest.fn(),
    enviarComercioRechazado: jest.fn(),
  };

  const dtoBase = (): RegistroComercioDto => ({
    representante: {
      nombre_completo: 'Carlos Mendoza',
      correo: 'carlos.mendoza@gmail.com',
      telefono: '88112233',
      contrasena: 'Leftry2026',
    },
    comercio: {
      id_categoria_comercio: 2,
      nombre_comercio: 'Restaurante Don Pepe',
      razon_social: 'Inversiones Don Pepe S.A.',
      ruc: 'J0310000012345',
      correo_contacto: 'contacto@donpepe.com.ni',
      telefono_contacto: '22781234',
    },
    establecimiento: {
      id_municipio: 1,
      nombre_establecimiento: 'Don Pepe Metrocentro',
      telefono_contacto: '22785678',
      direccion: 'Centro Comercial Metrocentro, módulo 12',
      latitud: 12.1286,
      longitud: -86.2655,
      horarios: [
        { dia_semana: 1, hora_apertura: '11:00', hora_cierre: '21:00' },
        { dia_semana: 2, hora_apertura: '11:00', hora_cierre: '21:00' },
      ],
    },
    acepta_terminos: true,
  });

  /** Deja todos los mocks en el escenario de un registro válido */
  const escenarioValido = () => {
    prismaMock.usuario.findUnique.mockResolvedValue(null);
    prismaMock.comercio.findFirst.mockResolvedValue(null);
    prismaMock.categoriaComercio.findUnique.mockResolvedValue({ id_categoria_comercio: 2, estado: true });
    prismaMock.municipio.findUnique.mockResolvedValue({ id_municipio: 1, estado: true });
    prismaMock.persona.create.mockResolvedValue({ id_persona: 'u-1' });
    prismaMock.comercio.create.mockResolvedValue({ id_comercio: 'c-1' });
    prismaMock.comercio.findUnique.mockResolvedValue({ id_representante: 'u-1', estado: 'PENDIENTE_VALIDACION' });
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    escenarioValido();
    const module = await Test.createTestingModule({
      providers: [
        ComerciosService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: MailService, useValue: mailMock },
      ],
    }).compile();
    service = module.get(ComerciosService);
  });

  describe('registrarComercio (HU-001)', () => {
    it('crea la cuenta del representante pendiente de activación', async () => {
      await service.registrarComercio(dtoBase());

      const usuario = prismaMock.persona.create.mock.calls[0][0].data.usuario.create;
      expect(usuario.correo).toBe('carlos.mendoza@gmail.com');
      expect(usuario.rol).toBe('REPRESENTANTE');
      expect(usuario.estado_cuenta).toBe('PENDIENTE_ACTIVACION');
      expect(usuario.contrasena_hash).not.toBe('Leftry2026');
    });

    it('crea el comercio en estado PENDIENTE_VALIDACION con el representante como responsable', async () => {
      await service.registrarComercio(dtoBase());

      const comercio = prismaMock.comercio.create.mock.calls[0][0].data;
      expect(comercio.id_representante).toBe('u-1');
      expect(comercio.estado).toBe('PENDIENTE_VALIDACION');
      expect(comercio.ruc).toBe('J0310000012345');
      expect(comercio.razon_social).toBe('Inversiones Don Pepe S.A.');
    });

    it('crea el primer establecimiento como casa matriz, con el representante como encargado y sus horarios', async () => {
      await service.registrarComercio(dtoBase());

      const est = prismaMock.establecimiento.create.mock.calls[0][0].data;
      expect(est.id_comercio).toBe('c-1');
      expect(est.id_encargado).toBe('u-1');
      expect(est.tipo_sede).toBe('CASA_MATRIZ');
      expect(est.latitud).toBe(12.1286);
      expect(est.horarios.create).toHaveLength(2);
      expect(est.horarios.create[0]).toEqual({
        dia_semana: 1,
        hora_apertura: new Date('1970-01-01T11:00:00.000Z'),
        hora_cierre: new Date('1970-01-01T21:00:00.000Z'),
      });
    });

    it('envía el correo de activación al representante', async () => {
      await service.registrarComercio(dtoBase());

      expect(prismaMock.tokenVerificacion.create.mock.calls[0][0].data.tipo).toBe('VERIFICAR_CORREO');
      expect(mailMock.enviarActivacion).toHaveBeenCalledWith(
        'carlos.mendoza@gmail.com',
        'Carlos Mendoza',
        expect.any(String),
      );
    });

    it('rechaza un correo de representante ya registrado', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'otro' });

      await expect(service.registrarComercio(dtoBase())).rejects.toThrow(ConflictException);
      expect(prismaMock.comercio.create).not.toHaveBeenCalled();
    });

    it('rechaza un RUC ya registrado', async () => {
      prismaMock.comercio.findFirst.mockResolvedValue({
        ruc: 'J0310000012345',
        razon_social: 'Otra Empresa S.A.',
        correo_contacto: 'otro@correo.com',
      });

      await expect(service.registrarComercio(dtoBase())).rejects.toThrow(/RUC/);
      expect(prismaMock.comercio.create).not.toHaveBeenCalled();
    });

    it('rechaza una razón social ya registrada', async () => {
      prismaMock.comercio.findFirst.mockResolvedValue({
        ruc: 'J0310000099999',
        razon_social: 'INVERSIONES DON PEPE S.A.',
        correo_contacto: 'otro@correo.com',
      });

      await expect(service.registrarComercio(dtoBase())).rejects.toThrow(/razón social/);
    });

    it('rechaza una categoría inexistente o inactiva', async () => {
      prismaMock.categoriaComercio.findUnique.mockResolvedValue({ id_categoria_comercio: 2, estado: false });

      await expect(service.registrarComercio(dtoBase())).rejects.toThrow(BadRequestException);
      expect(prismaMock.persona.create).not.toHaveBeenCalled();
    });

    it('rechaza un municipio inexistente', async () => {
      prismaMock.municipio.findUnique.mockResolvedValue(null);

      await expect(service.registrarComercio(dtoBase())).rejects.toThrow(BadRequestException);
      expect(prismaMock.persona.create).not.toHaveBeenCalled();
    });

    it('rechaza un horario cuyo cierre no es posterior a la apertura', async () => {
      const dto = dtoBase();
      dto.establecimiento.horarios = [{ dia_semana: 1, hora_apertura: '21:00', hora_cierre: '11:00' }];

      await expect(service.registrarComercio(dto)).rejects.toThrow(BadRequestException);
      expect(prismaMock.persona.create).not.toHaveBeenCalled();
    });
  });
    // ------------------------------------------------------------- Sucursales
  describe('agregarSucursal (HU-001)', () => {
    const sucursal = () => ({
      id_municipio: 1,
      nombre_establecimiento: 'Don Pepe Galerías',
      telefono_contacto: '22789999',
      direccion: 'Galerías Santo Domingo, plaza de comidas',
      latitud: 12.1025,
      longitud: -86.2491,
      horarios: [{ dia_semana: 6, hora_apertura: '10:00', hora_cierre: '22:00' }],
    });

    it('crea la sucursal con el representante como encargado y sus horarios', async () => {
      await service.agregarSucursal('c-1', 'u-1', sucursal());

      const est = prismaMock.establecimiento.create.mock.calls[0][0].data;
      expect(est.id_comercio).toBe('c-1');
      expect(est.id_encargado).toBe('u-1');
      expect(est.tipo_sede).toBe('SUCURSAL');
      expect(est.nombre_establecimiento).toBe('Don Pepe Galerías');
      expect(est.horarios.create).toEqual([
        {
          dia_semana: 6,
          hora_apertura: new Date('1970-01-01T10:00:00.000Z'),
          hora_cierre: new Date('1970-01-01T22:00:00.000Z'),
        },
      ]);
    });

    it('rechaza un comercio inexistente', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(null);

      await expect(service.agregarSucursal('c-x', 'u-1', sucursal())).rejects.toThrow(NotFoundException);
      expect(prismaMock.establecimiento.create).not.toHaveBeenCalled();
    });

    it('rechaza a un usuario que no es el representante del comercio', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue({ id_representante: 'u-2', estado: 'ACTIVO' });

      await expect(service.agregarSucursal('c-1', 'u-1', sucursal())).rejects.toThrow(ForbiddenException);
      expect(prismaMock.establecimiento.create).not.toHaveBeenCalled();
    });

    it('rechaza agregar sucursales a un comercio suspendido o rechazado', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue({ id_representante: 'u-1', estado: 'SUSPENDIDO' });
      await expect(service.agregarSucursal('c-1', 'u-1', sucursal())).rejects.toThrow(BadRequestException);

      prismaMock.comercio.findUnique.mockResolvedValue({ id_representante: 'u-1', estado: 'RECHAZADO' });
      await expect(service.agregarSucursal('c-1', 'u-1', sucursal())).rejects.toThrow(BadRequestException);

      expect(prismaMock.establecimiento.create).not.toHaveBeenCalled();
    });

    it('rechaza un horario cuyo cierre no es posterior a la apertura', async () => {
      const dto = sucursal();
      dto.horarios = [{ dia_semana: 6, hora_apertura: '22:00', hora_cierre: '10:00' }];

      await expect(service.agregarSucursal('c-1', 'u-1', dto)).rejects.toThrow(BadRequestException);
      expect(prismaMock.establecimiento.create).not.toHaveBeenCalled();
    });
  });

  describe('listarMisComercios (HU-001)', () => {
    it('devuelve solo los comercios del representante autenticado', async () => {
      prismaMock.comercio.findMany.mockResolvedValue([{ id_comercio: 'c-1' }]);

      const r = await service.listarMisComercios('u-1');

      expect(r).toEqual([{ id_comercio: 'c-1' }]);
      expect(prismaMock.comercio.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_representante: 'u-1' } }),
      );
    });
  });
  // ------------------------------------------------------------- HU-021
  describe('administración de comercios (HU-021)', () => {
    const comercioEn = (estado: string) => ({
      estado,
      nombre_comercio: 'Restaurante Don Pepe',
      representante: {
        correo: 'carlos.mendoza@gmail.com',
        persona: { nombre_completo: 'Carlos Mendoza' },
      },
    });

    beforeEach(() => {
      prismaMock.comercio.updateMany.mockResolvedValue({ count: 1 });
    });

    it('lista solo los comercios pendientes de validación', async () => {
      prismaMock.comercio.findMany.mockResolvedValue([]);

      await service.listarPendientes();

      expect(prismaMock.comercio.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { estado: 'PENDIENTE_VALIDACION' } }),
      );
    });

    it('responde 404 al pedir el detalle de un comercio inexistente', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(null);

      await expect(service.obtenerDetalle('c-x')).rejects.toThrow(NotFoundException);
    });

    it('al aprobar cambia el estado a ACTIVO y envía el correo de bienvenida', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(comercioEn('PENDIENTE_VALIDACION'));

      await service.aprobarComercio('c-1');

      expect(prismaMock.comercio.updateMany).toHaveBeenCalledWith({
        where: { id_comercio: 'c-1', estado: 'PENDIENTE_VALIDACION' },
        data: { estado: 'ACTIVO', motivo_estado: null, fecha_cambio_estado: expect.any(Date) },
      });
      expect(mailMock.enviarComercioAprobado).toHaveBeenCalledWith(
        'carlos.mendoza@gmail.com',
        'Carlos Mendoza',
        'Restaurante Don Pepe',
      );
    });

    it('al rechazar guarda el estado RECHAZADO con el motivo y lo notifica', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(comercioEn('PENDIENTE_VALIDACION'));

      await service.rechazarComercio('c-1', '  El RUC no corresponde a la razón social  ');

      expect(prismaMock.comercio.updateMany).toHaveBeenCalledWith({
        where: { id_comercio: 'c-1', estado: 'PENDIENTE_VALIDACION' },
        data: {
          estado: 'RECHAZADO',
          motivo_estado: 'El RUC no corresponde a la razón social',
          fecha_cambio_estado: expect.any(Date),
        },
      });
      expect(mailMock.enviarComercioRechazado).toHaveBeenCalledWith(
        'carlos.mendoza@gmail.com',
        'Carlos Mendoza',
        'Restaurante Don Pepe',
        'El RUC no corresponde a la razón social',
      );
    });

    it('no permite rechazar sin indicar el motivo', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(comercioEn('PENDIENTE_VALIDACION'));

      await expect(service.rechazarComercio('c-1', '   ')).rejects.toThrow(BadRequestException);
      expect(prismaMock.comercio.updateMany).not.toHaveBeenCalled();
    });

    it('no permite aprobar ni rechazar un comercio que ya no está pendiente', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(comercioEn('ACTIVO'));

      await expect(service.aprobarComercio('c-1')).rejects.toThrow(BadRequestException);
      await expect(service.rechazarComercio('c-1', 'Motivo cualquiera de prueba')).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.comercio.updateMany).not.toHaveBeenCalled();
      expect(mailMock.enviarComercioAprobado).not.toHaveBeenCalled();
    });

    it('responde 404 al aprobar un comercio inexistente', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(null);

      await expect(service.aprobarComercio('c-x')).rejects.toThrow(NotFoundException);
    });
  });
});