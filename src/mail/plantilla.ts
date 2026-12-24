const ENTIDADES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Evita que un dato escrito por un usuario se interprete como HTML en el cliente de correo */
export function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

export interface ContenidoCorreo {
  titulo: string;
  saludo: string;
  parrafos: string[];
  boton?: { texto: string; url: string };
  nota?: string;
}

/** Plantilla común de Leftry: devuelve la versión HTML y la de texto plano */
export function plantillaCorreo(c: ContenidoCorreo): { html: string; texto: string } {
  const e = escaparHtml;

  const boton = c.boton
    ? `<p style="margin:28px 0;text-align:center">
         <a href="${e(c.boton.url)}" style="background:#2e7d32;color:#ffffff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;display:inline-block">${e(c.boton.texto)}</a>
       </p>
       <p style="font-size:12px;color:#666">Si el botón no funciona, copia este enlace en tu navegador:<br>${e(c.boton.url)}</p>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:0;background:#f4f4f4;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:24px 0">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden">
        <tr><td style="background:#2e7d32;color:#ffffff;padding:20px 28px;font-size:22px;font-weight:bold">Leftry</td></tr>
        <tr><td style="padding:28px;color:#222;font-size:15px;line-height:1.5">
          <h1 style="font-size:20px;margin:0 0 16px">${e(c.titulo)}</h1>
          <p>${e(c.saludo)}:</p>
          ${c.parrafos.map((p) => `<p>${e(p)}</p>`).join('\n')}
          ${boton}
          ${c.nota ? `<p style="font-size:13px;color:#666">${e(c.nota)}</p>` : ''}
        </td></tr>
        <tr><td style="background:#fafafa;color:#888;font-size:12px;padding:16px 28px">
          Leftry · Excedentes de alimentos del sector HORECA en Managua.<br>
          Este es un mensaje automático; por favor no respondas a este correo.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const texto = [
    c.titulo,
    '',
    `${c.saludo}:`,
    '',
    ...c.parrafos,
    ...(c.boton ? ['', `${c.boton.texto}: ${c.boton.url}`] : []),
    ...(c.nota ? ['', c.nota] : []),
    '',
    '— Leftry',
  ].join('\n');

  return { html, texto };
}