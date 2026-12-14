// Barramento de eventos da aplicação: ponto único de integração (ex.: futuro JARVIS via WebSocket).
// Eventos: 'hands' (estado das mãos a cada quadro), 'gesture' (down/up/cancel/click), 'status' (métricas).
export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
