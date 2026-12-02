import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService, DatosNuevaOrden, errorDe } from '../../core/api.service';
import { Grabador, mensajeMicrofono } from '../../core/grabador';
import { DatosDictados, EstadoOrden, Orden, RecepcionPorVoz, TipoVehiculo, Vehiculo } from '../../core/modelos';
import { ETIQUETA_ESTADO, KmPipe, Patente, nombreVehiculo, normalizarPatente } from '../../shared/compartido';

type Paso = 'patente' | 'datos' | 'listo';

/**
 * Recibir un vehículo es la tarea más frecuente del mostrador, así que va en
 * pasos cortos: primero la patente; después solo lo que falta saber.
 */
@Component({
  selector: 'app-recibir',
  imports: [FormsModule, RouterLink, Patente, KmPipe],
  template: `
    <div class="contenedor angosto">
      @switch (paso()) {
        @case ('patente') {
          <form class="panel pila" (ngSubmit)="buscarPatente()">
            <h1>Recibir vehículo</h1>
            <div class="campo">
              <label for="patente">¿Qué patente tiene?</label>
              <input id="patente" name="patente" class="input patente-input" autocomplete="off"
                     autocapitalize="characters" placeholder="AB 123 CD" [(ngModel)]="patente" autofocus />
            </div>
            @if (error()) { <p class="aviso aviso-error" role="alert">{{ error() }}</p> }
            <button type="submit" class="btn btn-primario btn-ancho" [disabled]="!patente.trim() || ocupado()">
              {{ ocupado() ? 'Buscando…' : 'Seguir' }}
            </button>

            @if (vozDisponible()) {
              <div class="separador"><span>o dictalo</span></div>
              <button type="button" class="btn btn-oscuro btn-ancho btn-voz" [class.grabando]="grabando()"
                      [disabled]="interpretando() || ocupado()" (click)="alternarGrabacion()">
                @if (interpretando()) {
                  Entendiendo lo que dijiste…
                } @else if (grabando()) {
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>
                  Terminar · {{ tiempoGrabado() }}
                } @else {
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  Dictar los datos
                }
              </button>
              @if (!grabando() && !interpretando()) {
                <span class="ayuda">Decí la patente, marca y modelo, nombre y celular del dueño, los kilómetros y qué hay que hacerle.</span>
              }
            }
          </form>
        }

        @case ('datos') {
          <form class="pila">
            @if (dictado(); as d) {
              <div class="aviso aviso-info dictado">
                <strong>Lo completé con lo que dictaste.</strong> Revisá los datos antes de guardar.
                @if (d.aclaraciones.length) {
                  <ul>
                    @for (aclaracion of d.aclaraciones; track $index) { <li>{{ aclaracion }}</li> }
                  </ul>
                }
                <details>
                  <summary>Lo que entendí</summary>
                  <p>{{ d.transcripcion }}</p>
                </details>
              </div>
            }

            @if (patentesParecidas().length) {
              <div class="aviso aviso-info dictado">
                <strong>¿No será alguno de estos?</strong> Al escuchar se puede confundir una letra.
                @for (p of patentesParecidas(); track p.id) {
                  <button type="button" class="btn btn-borde btn-ancho" (click)="usarPatente(p.patente)">
                    {{ p.patente }} · {{ [p.marca, p.modelo].join(' ').trim() || 'Vehículo' }} de {{ p.cliente }}
                  </button>
                }
              </div>
            }

            <div class="panel pila">
              <div class="cabecera">
                <app-patente [valor]="patenteNormalizada()" [tipo]="vehiculo()?.tipo ?? tipo" [grande]="true" />
                <button type="button" class="btn-texto" (click)="volver()">Cambiar patente</button>
              </div>

              @if (vehiculo(); as v) {
                <div>
                  <h2>{{ nombre(v) }}</h2>
                  <p class="suave">
                    De {{ v.cliente.nombre }}
                    @if (v.km_actual) { · último registro {{ v.km_actual | km }} }
                  </p>
                </div>
                @if (v.orden_activa) {
                  <p class="aviso aviso-info">
                    Este vehículo ya está en el taller (orden n.º {{ v.orden_activa.numero }}).
                    <a [routerLink]="['/ordenes', v.orden_activa.id]">Ver la orden</a>
                  </p>
                }
              } @else {
                <p class="aviso aviso-info">Es la primera vez que viene. Cargá sus datos una sola vez y la próxima ya lo encontrás por la patente.</p>

                <div class="campo">
                  <span class="etiqueta" id="tipo-label">¿Es auto o moto?</span>
                  <div class="opciones" role="group" aria-labelledby="tipo-label">
                    <button type="button" class="opcion" [attr.aria-pressed]="tipo === 'auto'" (click)="tipo = 'auto'">Auto</button>
                    <button type="button" class="opcion" [attr.aria-pressed]="tipo === 'moto'" (click)="tipo = 'moto'">Moto</button>
                  </div>
                </div>

                <div class="fila fila-2">
                  <div class="campo">
                    <label for="marca">Marca</label>
                    <input id="marca" name="marca" class="input" placeholder="Fiat" [(ngModel)]="marca" />
                  </div>
                  <div class="campo">
                    <label for="modelo">Modelo</label>
                    <input id="modelo" name="modelo" class="input" placeholder="Cronos" [(ngModel)]="modelo" />
                  </div>
                </div>

                <div class="fila fila-2">
                  <div class="campo">
                    <label for="cliente">Nombre del dueño</label>
                    <input id="cliente" name="cliente" class="input" autocomplete="off" [(ngModel)]="clienteNombre" required />
                  </div>
                  <div class="campo">
                    <label for="telefono">Celular del dueño</label>
                    <input id="telefono" name="telefono" class="input" type="tel" inputmode="tel" placeholder="221 555-0143" [(ngModel)]="telefono" />
                    <span class="ayuda">Para avisarle por WhatsApp.</span>
                  </div>
                </div>
              }
            </div>

            @if (!vehiculo()?.orden_activa) {
              <div class="panel pila">
                <div class="campo">
                  <label for="motivo">¿Qué le pasa o qué hay que hacerle? <span class="suave">(opcional)</span></label>
                  <textarea id="motivo" name="motivo" class="textarea" placeholder="Ej: hace ruido al frenar, service de 10.000 km"
                            [(ngModel)]="motivo"></textarea>
                </div>
                <div class="campo km">
                  <label for="km">Kilómetros</label>
                  <input id="km" name="km" class="input" type="number" inputmode="numeric" min="0" [(ngModel)]="km" />
                </div>
              </div>

              @if (error()) {
                <p class="aviso aviso-error" role="alert">
                  {{ error() }}
                  @if (patenteInvalida()) {
                    <button type="button" class="btn-texto" (click)="formatoLibre = true; error.set(''); patenteInvalida.set(false)">
                      Es una patente extranjera o de otro formato
                    </button>
                  }
                </p>
              }

              <div class="campo">
                <span class="etiqueta" id="arranque-label">¿Ya sabés qué hay que hacerle?</span>
                <div class="arranque" role="group" aria-labelledby="arranque-label">
                  <button type="button" class="btn btn-primario btn-ancho" [disabled]="!puedeRecibir() || ocupado()"
                          (click)="recibir('en_reparacion')">
                    {{ elegido() === 'en_reparacion' ? 'Guardando…' : 'Sí, ya sé qué hacerle' }}
                  </button>
                  <button type="button" class="btn btn-primario btn-ancho" [disabled]="!puedeRecibir() || ocupado()"
                          (click)="recibir('diagnostico')">
                    {{ elegido() === 'diagnostico' ? 'Guardando…' : 'No, hay que revisarlo primero' }}
                  </button>
                </div>
                <span class="ayuda">Si lo revisás primero, después cargás el diagnóstico. Se puede cambiar desde la orden.</span>
              </div>
            }
          </form>
        }

        @case ('listo') {
          @if (creada(); as o) {
            <div class="panel pila centrado">
              <app-patente [valor]="o.vehiculo.patente" [tipo]="o.vehiculo.tipo" [grande]="true" />
              <h1>Ya está en el taller</h1>
              <p class="suave">Orden n.º {{ o.numero }}. Aparece en el tablero como {{ textoEstado(o.estado) }}.</p>

              @if (o.whatsapp_url) {
                <a class="btn btn-whatsapp btn-ancho" [href]="o.whatsapp_url" target="_blank" rel="noopener" (click)="avisar(o)">
                  Avisarle a {{ o.cliente.nombre }} por WhatsApp
                </a>
              }
              <a [routerLink]="['/ordenes', o.id]" class="btn btn-oscuro btn-ancho">Ver la orden</a>
              <button type="button" class="btn-texto" (click)="reiniciar()">Recibir otro vehículo</button>
            </div>
          }
        }
      }
    </div>
  `,
  styles: `
    .pila { display: flex; flex-direction: column; gap: 16px; }
    .panel + .panel { margin-top: 0; }
    .cabecera { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .etiqueta { font-weight: 600; font-size: .95rem; }
    .patente-input {
      font: 700 2rem var(--fuente-angosta); letter-spacing: 3px; text-transform: uppercase;
      text-align: center; min-height: 72px;
    }
    .patente-input::placeholder { color: #c3c9ce; }
    .km { max-width: 220px; }
    .arranque { display: flex; flex-direction: column; gap: 10px; }
    .centrado { align-items: center; text-align: center; }
    .separador { display: flex; align-items: center; gap: 12px; color: var(--texto-suave); font-size: .9rem; }
    .separador::before, .separador::after { content: ''; flex: 1; border-top: 1px solid var(--linea); }
    /* Botón grande: se toca con las manos sucias, a veces con un nudillo. */
    .btn-voz { min-height: 72px; font-size: 1.15rem; display: flex; align-items: center; justify-content: center; gap: 10px; }
    .btn-voz.grabando { background: var(--rojo); animation: latido 1.4s ease-in-out infinite; }
    @keyframes latido { 50% { opacity: .8; } }
    @media (prefers-reduced-motion: reduce) { .btn-voz.grabando { animation: none; } }
    .dictado { display: flex; flex-direction: column; gap: 8px; }
    .dictado ul { margin: 0; padding-left: 20px; }
    .dictado summary { cursor: pointer; color: var(--texto-suave); }
    .dictado details p { margin: 6px 0 0; font-style: italic; }
  `,
})
export class Recibir implements OnInit, OnDestroy {
  private api = inject(ApiService);
  readonly nombre = nombreVehiculo;
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private grabador = new Grabador();

  // Asistente por voz
  vozDisponible = signal(false);
  readonly grabando = this.grabador.grabando;
  readonly tiempoGrabado = computed(() => {
    const s = this.grabador.segundos();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });
  interpretando = signal(false);
  /** Lo último que se entendió por voz, combinado con los dictados anteriores. */
  dictado = signal<RecepcionPorVoz | null>(null);
  /** Solo mientras la patente en pantalla sea la dictada: si la cambian a mano, ya no aplican. */
  readonly patentesParecidas = computed(() => {
    const d = this.dictado();
    return !this.vehiculo() && d?.datos.patente === this.patenteNormalizada() ? d.parecidas : [];
  });

  paso = signal<Paso>('patente');
  vehiculo = signal<Vehiculo | null>(null);
  creada = signal<Orden | null>(null);
  ocupado = signal(false);
  error = signal('');
  /** Cuál de los dos botones se tocó, para mostrar "Guardando…" solo en ese. */
  elegido = signal<EstadoOrden | null>(null);
  patenteInvalida = signal(false);
  patenteNormalizada = signal('');

  patente = '';
  tipo: TipoVehiculo = 'auto';
  marca = '';
  modelo = '';
  clienteNombre = '';
  telefono = '';
  motivo = '';
  km: number | null = null;
  formatoLibre = false;

  ngOnInit() {
    // Viene desde la búsqueda del tablero con una patente que no existe.
    const desdeBusqueda = this.route.snapshot.queryParamMap.get('patente');
    if (desdeBusqueda) {
      this.patente = desdeBusqueda;
      this.buscarPatente();
    }
    if (Grabador.soportado()) {
      this.api.vozEstado().then((e) => this.vozDisponible.set(e.disponible)).catch(() => undefined);
    }
  }

  ngOnDestroy() {
    this.grabador.cancelar();
  }

  /** Un toque empieza a grabar, otro termina. Al terminar, manda el audio a interpretar. */
  async alternarGrabacion() {
    if (this.grabando()) {
      this.grabador.detener();
      return;
    }
    this.error.set('');
    let audio: Blob;
    try {
      audio = await this.grabador.grabar();
    } catch (err) {
      this.error.set(mensajeMicrofono(err));
      return;
    }
    if (!audio.size) return; // se canceló

    this.interpretando.set(true);
    try {
      await this.aplicarDictado(await this.api.recepcionPorVoz(audio));
    } catch (err) {
      this.error.set(errorDe(err).mensaje);
    } finally {
      this.interpretando.set(false);
    }
  }

  /**
   * Completa el formulario con lo dictado, como si lo hubiera escrito el mecánico.
   * No guarda nada: la orden se crea recién cuando toca uno de los botones de siempre.
   */
  private async aplicarDictado(nuevo: RecepcionPorVoz) {
    // Si ya se había dictado algo, se combina: así, si no se entendió la patente,
    // alcanza con grabar de nuevo solo la patente sin perder el resto.
    const anterior = this.dictado();
    const conPatente = nuevo.datos.patente ? nuevo : (anterior ?? nuevo);
    const recepcion: RecepcionPorVoz = {
      ...conPatente,
      transcripcion: anterior ? `${anterior.transcripcion}\n${nuevo.transcripcion}` : nuevo.transcripcion,
      datos: combinar(anterior?.datos, nuevo.datos),
      aclaraciones: nuevo.aclaraciones,
    };
    this.dictado.set(recepcion);

    const d = recepcion.datos;
    this.tipo = d.tipo ?? this.tipo;
    this.marca = d.marca ?? this.marca;
    this.modelo = d.modelo ?? this.modelo;
    this.clienteNombre = d.cliente_nombre ?? this.clienteNombre;
    this.telefono = d.cliente_telefono ?? this.telefono;
    this.motivo = d.motivo ?? this.motivo;
    this.km = d.km ?? this.km;

    if (!d.patente) {
      this.error.set('No escuché la patente. Escribila o tocá Dictar y decí solo la patente.');
      return;
    }
    this.patente = d.patente;
    if (!recepcion.patente_valida) {
      this.error.set(`Entendí la patente ${d.patente}, pero no tiene formato argentino. Corregila o, si es extranjera, tocá Seguir.`);
      return;
    }
    // La patente es la llave: con ella se sigue por el camino de siempre
    // (si el vehículo ya existe lo abre, si no, va al alta con los datos dictados).
    await this.buscarPatente();
  }

  usarPatente(patente: string) {
    this.patente = patente;
    this.buscarPatente();
  }

  async buscarPatente() {
    const patente = normalizarPatente(this.patente);
    if (!patente) return;
    this.patenteNormalizada.set(patente);
    this.ocupado.set(true);
    this.error.set('');
    try {
      const vehiculo = await this.api.vehiculoPorPatente(patente);
      this.vehiculo.set(vehiculo);
      this.km = this.dictado()?.datos.km ?? vehiculo.km_actual;
      this.paso.set('datos');
    } catch (err) {
      const e = errorDe(err);
      if (e.codigo === 'NO_ENCONTRADO') {
        this.vehiculo.set(null);
        this.paso.set('datos');
      } else {
        this.error.set(e.mensaje);
      }
    } finally {
      this.ocupado.set(false);
    }
  }

  puedeRecibir() {
    return this.vehiculo() ? true : this.clienteNombre.trim().length >= 2;
  }

  /**
   * El estado inicial lo decide el taller acá, que es cuando sabe la respuesta:
   * si hay que revisarlo arranca en diagnóstico, si no, derecho a reparación.
   */
  async recibir(estadoInicial: EstadoOrden) {
    const v = this.vehiculo();
    const datos: DatosNuevaOrden = {
      motivo: this.motivo.trim(),
      km_ingreso: this.km || null,
      estado_inicial: estadoInicial,
    };
    if (v) {
      datos.vehiculo_id = v.id;
    } else {
      datos.vehiculo = {
        patente: this.patenteNormalizada(),
        tipo: this.tipo,
        marca: this.marca.trim() || undefined,
        modelo: this.modelo.trim() || undefined,
        cliente: { nombre: this.clienteNombre.trim(), telefono: this.telefono.trim() || undefined },
        formato_libre: this.formatoLibre || undefined,
      };
    }

    this.ocupado.set(true);
    this.elegido.set(estadoInicial);
    this.error.set('');
    try {
      this.creada.set(await this.api.crearOrden(datos));
      this.paso.set('listo');
    } catch (err) {
      const e = errorDe(err);
      const detallePatente = e.detalles?.['vehiculo.patente'];
      this.patenteInvalida.set(Boolean(detallePatente));
      this.error.set(detallePatente ? String(detallePatente) : e.mensaje);
    } finally {
      this.ocupado.set(false);
      this.elegido.set(null);
    }
  }

  textoEstado(estado: EstadoOrden) {
    return ETIQUETA_ESTADO[estado].toLowerCase();
  }

  /** El link lo abre el navegador; acá solo queda registrado en la bitácora. */
  avisar(orden: Orden) {
    this.api.registrarAviso(orden.id, 'recibido').catch(() => undefined);
  }

  volver() {
    this.paso.set('patente');
    this.error.set('');
  }

  reiniciar() {
    Object.assign(this, { patente: '', tipo: 'auto', marca: '', modelo: '', clienteNombre: '', telefono: '', motivo: '', km: null, formatoLibre: false });
    this.vehiculo.set(null);
    this.creada.set(null);
    this.dictado.set(null);
    this.paso.set('patente');
    this.router.navigate(['/recibir']);
  }
}

/** Lo nuevo pisa a lo anterior, salvo lo que esta vez no se dijo. */
function combinar(anterior: DatosDictados | undefined, nuevo: DatosDictados): DatosDictados {
  if (!anterior) return nuevo;
  const conValor = Object.entries(nuevo).filter(([, valor]) => valor != null);
  return { ...anterior, ...Object.fromEntries(conValor) };
}
