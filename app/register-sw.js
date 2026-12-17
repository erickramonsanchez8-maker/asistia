'use strict';
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/asistia/app/sw.js', { scope: '/asistia/app/' })
      .catch(error => console.warn('ASISTIA: no se pudo activar el modo sin conexión.', error));
  });
}
