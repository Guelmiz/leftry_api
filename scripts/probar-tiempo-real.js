// Uso: node scripts/probar-tiempo-real.js <ACCESS_TOKEN> <ID_ESTABLECIMIENTO>
const { io } = require('socket.io-client');

const [token, idEstablecimiento] = process.argv.slice(2);
const socket = io('http://localhost:3000/tiempo-real', { auth: { token } });

socket.on('connect', async () => {
  console.log('✅ Conectado:', socket.id);
  console.log('Catálogo:', await socket.timeout(5000).emitWithAck('suscribir-catalogo'));
  if (idEstablecimiento) {
    const r = await socket
      .timeout(5000)
      .emitWithAck('suscribir-establecimiento', { id_establecimiento: idEstablecimiento })
      .catch(() => 'sin respuesta (ver error arriba)');
    console.log('Establecimiento:', r);
  }
  console.log('Esperando eventos... (Ctrl + C para salir)');
});

socket.on('stock-actualizado', (d) => console.log('📦 stock-actualizado', d));
socket.on('reserva-entrante', (d) => console.log('🔔 reserva-entrante', d));
socket.on('exception', (e) => console.log('⚠️  Error del servidor:', e));
socket.on('connect_error', (e) => console.log('❌ No se pudo conectar:', e.message));