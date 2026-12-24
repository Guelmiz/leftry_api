import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';
import { TRANSPORTE_CORREO } from './transporte/transporte.interface';

describe('MailService', () => {
  let service: MailService;
  const transporteMock = { enviar: jest.fn() };
  const configMock = { get: jest.fn().mockReturnValue('http://localhost:3001/') };

  /** Último mensaje entregado al transporte */
  const enviado = () => transporteMock.enviar.mock.calls[0][0];

  beforeEach(async () => {
    jest.clearAllMocks();
    transporteMock.enviar.mockResolvedValue({ id: 'm-1' });

    const module = await Test.createTestingModule({
      providers: [
        MailService,
        { provide: TRANSPORTE_CORREO, useValue: transporteMock },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();
    service = module.get(MailService);
  });

  it('activación: enlace al frontend con el token y vigencia de 24 h', async () => {
    await service.enviarActivacion('maria.lopez@gmail.com', 'María José López', 'tok123');

    expect(enviado()).toMatchObject({ para: 'maria.lopez@gmail.com', asunto: 'Activa tu cuenta en Leftry' });
    expect(enviado().html).toContain('href="http://localhost:3001/activar-cuenta?token=tok123"');
    expect(enviado().texto).toContain('Hola María José López');
    expect(enviado().texto).toContain('24 horas');
  });

  it('recuperación: enlace para restablecer la contraseña con vigencia de 30 minutos', async () => {
    await service.enviarRecuperacion('maria.lopez@gmail.com', 'María', 'tok456');

    expect(enviado().asunto).toBe('Restablece tu contraseña de Leftry');
    expect(enviado().texto).toContain('http://localhost:3001/restablecer-contrasena?token=tok456');
    expect(enviado().texto).toContain('30 minutos');
  });

  it('comercio aprobado y rechazado incluyen el nombre del comercio y, al rechazar, el motivo', async () => {
    await service.enviarComercioAprobado('carlos@gmail.com', 'Carlos', 'Restaurante Don Pepe');
    await service.enviarComercioRechazado('ana@gmail.com', 'Ana', 'Café La Esquina', 'El RUC no coincide');

    const [aprobado, rechazado] = transporteMock.enviar.mock.calls.map((c) => c[0]);
    expect(aprobado.asunto).toBe('Tu comercio fue aprobado en Leftry');
    expect(aprobado.texto).toContain('Restaurante Don Pepe');
    expect(rechazado.asunto).toBe('Tu solicitud de comercio en Leftry fue rechazada');
    expect(rechazado.texto).toContain('El RUC no coincide');
  });

  it('invitación al encargado: enlace para establecer la contraseña con vigencia de 72 h', async () => {
    await service.enviarInvitacionEncargado('jose@gmail.com', 'José', 'Don Pepe Metrocentro', 'tok789');

    expect(enviado().asunto).toBe('Te asignaron como encargado de Don Pepe Metrocentro en Leftry');
    expect(enviado().texto).toContain('http://localhost:3001/restablecer-contrasena?token=tok789');
    expect(enviado().texto).toContain('72 horas');
  });

  it('escapa en el HTML los datos escritos por usuarios', async () => {
    await service.enviarComercioRechazado('ana@gmail.com', 'Ana', '<b>Café</b>', '<script>x</script>');

    expect(enviado().html).not.toContain('<script>x</script>');
    expect(enviado().html).toContain('&lt;script&gt;x&lt;/script&gt;');
  });

  it('si el envío falla, registra el error pero no interrumpe la operación', async () => {
    transporteMock.enviar.mockRejectedValue(new Error('SMTP caído'));

    await expect(service.enviarActivacion('maria@gmail.com', 'María', 'tok')).resolves.toBeUndefined();
  });
});