import { signal } from '@angular/core';

/** Alcanza de sobra para dictar un ingreso y pone un techo a lo que cuesta interpretarlo. */
const MAXIMO_SEGUNDOS = 90;

/**
 * Graba audio del micrófono con MediaRecorder. Cada navegador elige su formato
 * (Chrome y Android graban webm; Safari, mp4) y el backend acepta los dos.
 * El navegador solo da acceso al micrófono en HTTPS o en localhost.
 */
export class Grabador {
  readonly grabando = signal(false);
  readonly segundos = signal(0);

  private grabadora?: MediaRecorder;
  private reloj?: ReturnType<typeof setInterval>;
  private descartar = false;

  static soportado() {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  /**
   * Pide el micrófono, graba y resuelve con el audio cuando se llama a detener()
   * o se llega al máximo. Si se canceló, resuelve con un audio vacío.
   */
  async grabar(): Promise<Blob> {
    const microfono = await navigator.mediaDevices.getUserMedia({ audio: true });
    const grabadora = new MediaRecorder(microfono);
    const partes: Blob[] = [];
    this.grabadora = grabadora;
    this.descartar = false;

    return new Promise((resolve, reject) => {
      grabadora.ondataavailable = (e) => {
        if (e.data.size > 0) partes.push(e.data);
      };
      grabadora.onstop = () => {
        this.terminar(microfono);
        resolve(this.descartar ? new Blob() : new Blob(partes, { type: grabadora.mimeType || partes[0]?.type }));
      };
      grabadora.onerror = () => {
        this.terminar(microfono);
        reject(new Error('Falló la grabación.'));
      };

      grabadora.start();
      this.grabando.set(true);
      this.segundos.set(0);
      this.reloj = setInterval(() => {
        this.segundos.update((s) => s + 1);
        if (this.segundos() >= MAXIMO_SEGUNDOS) this.detener();
      }, 1000);
    });
  }

  detener() {
    if (this.grabadora?.state === 'recording') this.grabadora.stop();
  }

  /** Corta sin usar lo grabado, por ejemplo al salir de la pantalla. */
  cancelar() {
    this.descartar = true;
    this.detener();
  }

  private terminar(microfono: MediaStream) {
    clearInterval(this.reloj);
    // Libera el micrófono: si no, el navegador sigue mostrando que está en uso.
    microfono.getTracks().forEach((pista) => pista.stop());
    this.grabando.set(false);
    this.grabadora = undefined;
  }
}

/** Mensaje entendible para los errores de getUserMedia. */
export function mensajeMicrofono(err: unknown): string {
  const nombre = err instanceof DOMException ? err.name : '';
  if (nombre === 'NotAllowedError') return 'Para dictar, permití el uso del micrófono en el navegador.';
  if (nombre === 'NotFoundError') return 'No se encontró un micrófono en este dispositivo.';
  return 'No se pudo usar el micrófono. Probá de nuevo o cargalo a mano.';
}
