const sendMail = jest.fn();
const createTransport = jest.fn(() => ({ sendMail }));
const getTestMessageUrl = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: (...args: unknown[]) => createTransport(...(args as [])),
  getTestMessageUrl: (...args: unknown[]) => getTestMessageUrl(...(args as [])),
}));

import { TransporteLog } from './transporte-log';
import { TransporteSmtp } from './transporte-smtp';

const mensaje = {
  para: 'maria.lopez@gmail.com',
  asunto: 'Activa tu cuenta',
  html: '<p>Hola</p>',
  texto: 'Hola',
};

const configCon = (valores: Record<string, string>) => ({ get: (clave: string) => valores[clave] }) as any;

describe('Transportes de correo', () => {
  beforeEach(() => jest.clearAllMocks());

  it('TransporteLog no envía nada y devuelve un identificador', async () => {
    const r = await new TransporteLog().enviar(mensaje);

    expect(r.id).toMatch(/^log-/);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('TransporteSmtp se configura con las variables SMTP_*', () => {
    new TransporteSmtp(
      configCon({
        SMTP_HOST: 'smtp.ethereal.email',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_USER: 'usuario',
        SMTP_PASS: 'clave',
        MAIL_FROM: 'Leftry <no-responder@leftry.ni>',
      }),
    );

    expect(createTransport).toHaveBeenCalledWith({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: 'usuario', pass: 'clave' },
    });
  });

  it('TransporteSmtp envía con remitente, destinatario, HTML y texto, y devuelve la vista previa', async () => {
    sendMail.mockResolvedValue({ messageId: '<abc@leftry>' });
    getTestMessageUrl.mockReturnValue('https://ethereal.email/message/xyz');

    const transporte = new TransporteSmtp(
      configCon({ SMTP_HOST: 'smtp.ethereal.email', SMTP_PORT: '587', MAIL_FROM: 'Leftry <no-responder@leftry.ni>' }),
    );
    const r = await transporte.enviar(mensaje);

    expect(sendMail).toHaveBeenCalledWith({
      from: 'Leftry <no-responder@leftry.ni>',
      to: 'maria.lopez@gmail.com',
      subject: 'Activa tu cuenta',
      html: '<p>Hola</p>',
      text: 'Hola',
    });
    expect(r).toEqual({ id: '<abc@leftry>', vista_previa: 'https://ethereal.email/message/xyz' });
  });

  it('TransporteSmtp exige SMTP_HOST', () => {
    expect(() => new TransporteSmtp(configCon({}))).toThrow('SMTP_HOST');
  });
});