// Uso: node scripts/crear-cuenta-ethereal.mjs
import nodemailer from 'nodemailer';

const cuenta = await nodemailer.createTestAccount();
console.log('\nCopia estas líneas en tu .env:\n');
console.log('MAIL_TRANSPORTE=smtp');
console.log(`SMTP_HOST=${cuenta.smtp.host}`);
console.log(`SMTP_PORT=${cuenta.smtp.port}`);
console.log(`SMTP_SECURE=${cuenta.smtp.secure}`);
console.log(`SMTP_USER=${cuenta.user}`);
console.log(`SMTP_PASS=${cuenta.pass}`);
console.log('\nBuzón web: https://ethereal.email/login (mismo usuario y contraseña)\n');