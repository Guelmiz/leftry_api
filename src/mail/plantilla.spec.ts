import { escaparHtml, plantillaCorreo } from './plantilla';

describe('Plantilla de correo', () => {
  it('escapa los caracteres especiales de HTML', () => {
    expect(escaparHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });

  it('genera HTML y texto con título, párrafos y botón', () => {
    const r = plantillaCorreo({
      titulo: 'Activa tu cuenta',
      saludo: 'Hola María',
      parrafos: ['Gracias por registrarte en Leftry.'],
      boton: { texto: 'Activar cuenta', url: 'http://localhost:3001/activar-cuenta?token=abc' },
      nota: 'El enlace vence en 24 horas.',
    });

    expect(r.html).toContain('Activa tu cuenta');
    expect(r.html).toContain('href="http://localhost:3001/activar-cuenta?token=abc"');
    expect(r.texto).toContain('Hola María');
    expect(r.texto).toContain('Activar cuenta: http://localhost:3001/activar-cuenta?token=abc');
    expect(r.texto).toContain('El enlace vence en 24 horas.');
  });

  it('nunca inserta sin escapar lo que escribió un usuario', () => {
    const r = plantillaCorreo({
      titulo: 'Comercio aprobado',
      saludo: 'Hola <b>Carlos</b>',
      parrafos: ['Tu comercio <img src=x onerror=alert(1)> fue aprobado.'],
    });

    expect(r.html).not.toContain('<img src=x');
    expect(r.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(r.html).not.toContain('<b>Carlos</b>');
  });
});