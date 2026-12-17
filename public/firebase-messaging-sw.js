/* LISA web-push service worker (standard Firebase setup).
 * The config below is the PUBLIC Firebase web config (safe to ship in client
 * code). Handles background pushes (tab closed/unfocused) + click-through.
 */
/* global importScripts, firebase, clients */
importScripts('https://www.gstatic.com/firebasejs/11.3.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.3.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyDqMqyZaaxhtLjigxhozcVsg1GyxuVZk8A',
  authDomain: 'lisa-councilgpt.firebaseapp.com',
  projectId: 'lisa-councilgpt',
  messagingSenderId: '978967972010',
  appId: '1:978967972010:web:eca214e1f8e67d7baa68d3',
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const n = payload.notification || {};
  self.registration.showNotification(n.title || 'LISA', {
    body: n.body || '',
    icon: '/icon.png',
    data: payload.data || {},
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification && event.notification.data && event.notification.data.link) || '/dashboard/assistant';
  event.waitUntil(clients.openWindow(link));
});
