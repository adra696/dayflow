// Icone del saluto di Oggi (5 dic 2026, scelte alla cieca in spike/icone-saluto/, sorgente scelto.js).
// Markup interno di un svg 24×24 a tratto 1.7 (attributi sul tag svg in DawnBand); la parte .fill è una tinta al 22%.
// Chiavi = ultima parte delle chiavi i18n oggi.hello.* (greetingKey).
const GREETING_ICONS = {
  // sole che sorge sull'orizzonte
  morning: '<path class="fill" d="M7 17a5 5 0 0 1 10 0z"/><path d="M7 17a5 5 0 0 1 10 0M3 17h18M12 10.5v-2M7.4 12.4L6 11M16.6 12.4L18 11M8 20.5h8"/>',
  // lo stesso sole, intero e centrato
  afternoon: '<circle class="fill" cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="5"/><path d="M12 5.5v-2M12 18.5v2M5.5 12h-2M18.5 12h2M7.4 7.4L6 6M16.6 7.4L18 6M7.4 16.6L6 18M16.6 16.6L18 18"/>',
  // cupola del sole che tramonta e la prima luna
  evening: '<path class="fill" d="M7.4 17A5 5 0 0 1 16.6 17z"/><path d="M7.4 17A5 5 0 0 1 16.6 17M3 17h18M8 20.5h8"/><path class="fill" d="M15.5 4.5a3.2 3.2 0 1 0 3.6 4.4 2.6 2.6 0 0 1-3.6-4.4z"/><path d="M15.5 4.5a3.2 3.2 0 1 0 3.6 4.4 2.6 2.6 0 0 1-3.6-4.4z"/>',
  // luna
  night: '<path class="fill" d="M10.8 6A4 4 0 1 0 14.8 11.3A3.3 3.3 0 0 1 10.8 6z"/><path d="M10.8 6A4 4 0 1 0 14.8 11.3A3.3 3.3 0 0 1 10.8 6zM5 18h8M9 21h8"/>',
};

export { GREETING_ICONS };
