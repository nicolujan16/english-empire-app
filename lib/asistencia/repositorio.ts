/**
 * Acceso a Firestore del registro de asistencia del personal.
 * Todo lo que lee o escribe la UI pasa por acá, así los componentes no
 * conocen Firebase y se pueden probar con un repositorio mock.
 *
 * Usa la base del instituto (english-empire-2026):
 * - Secretarias: `Personal/{uid}`, con el mismo id que su cuenta del panel (`Admins`, rol
 *                "secretario") (+ `PersonalLiquidacion` con el precio por hora, solo director)
 * - Profesoras:  `Teachers` (las mismas cuentas del portal docente)
 * - Datos bancarios (alias y CBU/CVU) de cualquiera: en `PersonalLiquidacion`, solo director
 * - Cursos:      `Cursos` (los de Admin → Cursos) + titulares desde `Teachers.cursosAsignados`
 *                + `CursosLiquidacion` (monto fijo y porcentajes; solo director)
 *                + alumnos del mes desde `Cuotas` (alumnosDelMes.ts; solo director)
 * - Registros:   `Jornadas`, `ClasesDictadas`, `DiasEspeciales`
 */
import {
	Timestamp,
	FieldPath,
	arrayRemove,
	arrayUnion,
	collection,
	deleteField,
	doc,
	getDoc,
	getDocs,
	onSnapshot,
	query,
	serverTimestamp,
	where,
	writeBatch,
	type DocumentData,
	type WriteBatch,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebaseConfig";
import { crearCuentaSecretario } from "@/lib/services/adminsServices";
import { crearCuentaProfesor } from "@/lib/services/teachersServices";
import { cicloDelDoc } from "@/lib/ciclos";
import { suscribirAlumnosDelMes, type AlumnosPorCurso } from "./alumnosDelMes";
import { interpretarHorarios, vigenciaDelCurso } from "./cursosInstituto";
import { diaSemanaDeFecha, fechaHoraAR, horaAR, minutosEntre } from "./fechas";
import { leerDatosBancarios } from "./datosBancarios";
import { leerDiasAsignados, titularesDelDia } from "./titulares";
import {
	idClaseDictada,
	nombreCompleto,
	type CambioHistorial,
	type ClaseDictada,
	type Curso,
	type DiaEspecial,
	type DiaSemana,
	type DatosBancarios,
	type DiaEspecialInput,
	type Jornada,
	type LiquidacionCursoInput,
	type Persona,
	type PersonaInput,
} from "./tipos";

// ─── Nombres de colecciones ───────────────────────────────────────────────────

export const COL = {
	personal: "Personal", // secretarias (id = uid de su cuenta en Admins)
	admins: "Admins", // cuentas del panel: las secretarias son las de rol "secretario"
	personalLiquidacion: "PersonalLiquidacion", // precio por hora (solo director)
	teachers: "Teachers", // profesoras
	cursos: "Cursos",
	cursosLiquidacion: "CursosLiquidacion", // pago de profesoras por curso (solo director)
	users: "Users",
	hijos: "Hijos",
	jornadas: "Jornadas",
	clasesDictadas: "ClasesDictadas",
	diasEspeciales: "DiasEspeciales",
	fichadas: "Fichadas",
	recibos: "RecibosPersonal",
	recibosManuales: "RecibosManuales",
	clasesParticulares: "ClasesParticulares",
	recibosImagenes: "RecibosPersonalImagenes",
	// Resumen que ve la dueña del recibo ("Mis recibos"), sin porcentajes ni montos fijos
	recibosPublicados: "RecibosPersonalPublicados",
	contadores: "Contadores",
	configuracion: "ConfiguracionAsistencia", // doc "general": fecha de inicio del registro
	llaveros: "Llaveros",
	// Quién hizo cada carga o corrección manual. Nadie la lee desde la app: solo el
	// desarrollador desde la consola de Firebase (reglas: create sí, read no).
	auditoria: "AuditoriaAsistencia",
} as const;

/**
 * Deja constancia de una carga o corrección manual en AuditoriaAsistencia, en el
 * mismo batch que el cambio (si el cambio falla, no queda registro y viceversa).
 */
export function auditar(
	batch: WriteBatch,
	a: {
		accion: string;
		coleccion: string;
		docId: string;
		motivo?: string | null;
		detalle?: Record<string, string | number | boolean | null>;
	},
) {
	batch.set(doc(collection(db, COL.auditoria)), {
		accion: a.accion,
		coleccion: a.coleccion,
		docId: a.docId,
		motivo: a.motivo ?? null,
		detalle: a.detalle ?? null,
		porUid: auth.currentUser?.uid ?? "desconocido",
		porEmail: auth.currentUser?.email ?? null,
		en: serverTimestamp(),
	});
}

/** Desde cuándo cuenta el registro si el director todavía no eligió una fecha */
export const FECHA_INICIO_POR_DEFECTO = "2026-11-01";

export interface ConfiguracionAsistencia {
	/** "YYYY-MM-DD": antes de esta fecha no se esperan clases ni hay pendientes */
	fechaInicio: string;
	/** false = no hay doc guardado y se está usando FECHA_INICIO_POR_DEFECTO */
	guardada: boolean;
}

/** Una cuenta del panel (Admins) con rol "secretario" */
export interface CuentaSecretaria {
	uid: string;
	nombre: string;
	apellido: string;
	email: string;
	activo: boolean;
}

/**
 * Admins guarda el nombre completo junto ("María Laura Pérez"): se toma la última
 * palabra como apellido. Si el doc ya trae `apellido` aparte, se usa ese.
 */
export function separarNombre(d: DocumentData): { nombre: string; apellido: string } {
	const completo = String(d.nombre ?? "").trim().replace(/\s+/g, " ");
	const apellido = typeof d.apellido === "string" ? d.apellido.trim() : "";
	if (apellido) {
		const sinApellido = completo.endsWith(` ${apellido}`)
			? completo.slice(0, -apellido.length - 1)
			: completo;
		return { nombre: sinApellido, apellido };
	}
	const i = completo.lastIndexOf(" ");
	return i === -1
		? { nombre: completo, apellido: "" }
		: { nombre: completo.slice(0, i), apellido: completo.slice(i + 1) };
}

// ─── Interfaz (lo que consume la UI) ──────────────────────────────────────────

/** Escrituras que se suman al mismo lote de una carga manual (ver RepositorioCarga) */
export type AlGuardar = (batch: WriteBatch) => void;

export interface RegistrosDelDia {
	jornadas: Jornada[];
	clases: ClaseDictada[];
}

export interface OpcionesLectura {
	/**
	 * Solo para el director: suma precios por hora, datos bancarios del personal y
	 * datos de pago de los cursos.
	 * Sin esto no se lee nada de dinero (las reglas se lo niegan a las secretarias).
	 * Los alumnos de cada curso dependen del mes: ver suscribirAlumnosDelMes.
	 */
	conLiquidacion?: boolean;
}

export interface RepositorioCarga {
	suscribirPersonal(
		cb: (p: Persona[]) => void,
		onError?: (e: Error) => void,
		opciones?: OpcionesLectura,
	): () => void;
	suscribirCursos(
		cb: (c: Curso[]) => void,
		onError?: (e: Error) => void,
		opciones?: OpcionesLectura,
	): () => void;
	/**
	 * Alumnos de cada curso en el mes "YYYY-MM": los que tienen cuota pendiente o pagada
	 * (ver alumnosDelMes.ts). Solo director.
	 */
	suscribirAlumnosDelMes(
		periodo: string,
		cb: (a: AlumnosPorCurso) => void,
		onError?: (e: Error) => void,
	): () => void;
	/**
	 * Alta o edición. Una profesora nueva crea su cuenta del portal docente (Auth + Teachers);
	 * una secretaria nueva, su cuenta del panel (Auth + Admins con rol secretario).
	 */
	guardarPersona(datos: PersonaInput, existente?: Persona): Promise<void>;
	/** Cuentas del panel con rol "secretario" (Admins), con el nombre separado en nombre y apellido */
	cuentasDeSecretarias(): Promise<CuentaSecretaria[]>;
	/**
	 * Crea `Personal/{uid}` para cada cuenta de secretario que todavía no está en el
	 * registro (las que ya están se saltean). Devuelve cuántas se agregaron.
	 */
	traerSecretariasDelPanel(cuentas: CuentaSecretaria[]): Promise<number>;
	cambiarActivoPersona(persona: Persona, activo: boolean): Promise<void>;
	/**
	 * Una secretaria que también es profesora: crea (o reactiva) su `Teachers/{uid}`,
	 * con el mismo id que su cuenta del panel. Entra al portal docente con el mismo
	 * email y contraseña, y se le asignan cursos como a cualquier profesora.
	 */
	hacerTambienProfesora(persona: Persona): Promise<void>;
	/** Precio por hora de varias secretarias de una sola vez */
	guardarPreciosHora(
		cambios: { personalId: string; precioHora: number | null }[],
	): Promise<void>;
	/** Alias y CBU/CVU de varias personas (secretarias o profesoras) de una sola vez */
	guardarDatosBancarios(
		cambios: { personalId: string; datos: DatosBancarios }[],
	): Promise<void>;
	/** Titulares (Teachers.cursosAsignados) y datos de pago (CursosLiquidacion) de un curso */
	guardarLiquidacionCurso(curso: Curso, datos: LiquidacionCursoInput): Promise<void>;
	/**
	 * Asigna o quita un curso a una profesora (Teachers.cursosAsignados): es la misma
	 * asignación que Configuración → Gestionar profesores y el portal docente.
	 */
	asignarCursoAProfesora(profesoraId: string, cursoId: string): Promise<void>;
	quitarCursoAProfesora(profesoraId: string, cursoId: string): Promise<void>;
	/** Configuración del registro (fecha de inicio). Si no hay doc, usa la de por defecto */
	suscribirConfiguracion(
		cb: (c: ConfiguracionAsistencia) => void,
		onError?: (e: Error) => void,
	): () => void;
	/** Solo director */
	guardarFechaInicio(fecha: string): Promise<void>;
	suscribirRegistrosDelDia(
		fecha: string,
		cb: (r: RegistrosDelDia) => void,
		onError?: (e: Error) => void,
	): () => void;
	/**
	 * true = las cargas manuales (jornadas y clases) no se guardan: se mandan como pedido
	 * para que el director las confirme (ver solicitudes.ts). Es el de las secretarias.
	 */
	conConfirmacion?: boolean;
	// Cargas manuales. `extra` suma escrituras al mismo lote (al aprobar un pedido, se
	// marca aprobado junto con el cambio: o se guardan los dos o ninguno)
	crearJornadaManual(
		input: {
			persona: Persona;
			fecha: string;
			entrada: string; // "HH:MM"
			salida: string; // "HH:MM"
			motivo: string;
		},
		extra?: AlGuardar,
	): Promise<void>;
	editarJornada(
		jornada: Jornada,
		cambios: { entrada: string; salida: string | null },
		motivo: string,
		extra?: AlGuardar,
	): Promise<void>;
	anularJornada(jornada: Jornada, motivo: string, extra?: AlGuardar): Promise<void>;
	crearClaseManual(
		input: {
			curso: Curso;
			fecha: string;
			horaInicio: string;
			horaFin: string;
			profesora: Persona;
			motivo: string;
		},
		extra?: AlGuardar,
	): Promise<void>;
	editarClase(
		clase: ClaseDictada,
		/** `titularIds`: las titulares de ese día según la asignación actual (titularesDelDia) */
		cambios: { profesora: Persona; contarIgual: boolean; titularIds?: string[] },
		motivo: string,
		extra?: AlGuardar,
	): Promise<void>;
	anularClase(clase: ClaseDictada, motivo: string, extra?: AlGuardar): Promise<void>;
	/**
	 * Una clase sin registro guardado que el calendario cuenta como dada (secretaria que
	 * también es profesora y estaba en su turno): Juan dice que no la dio nadie. Queda
	 * guardada como Anulada, y eso manda sobre lo calculado.
	 */
	anularClaseEnSuTurno(
		input: {
			curso: Curso;
			fecha: string;
			horaInicio: string;
			horaFin: string;
			profesora: Persona;
			motivo: string;
		},
		extra?: AlGuardar,
	): Promise<void>;
	/** Los días especiales guardados del año (sin los predeterminados: ver feriados.ts) */
	suscribirDiasEspeciales(
		anio: number,
		cb: (d: DiaEspecial[]) => void,
		onError?: (e: Error) => void,
	): () => void;
	guardarDiaEspecial(datos: DiaEspecialInput, id?: string): Promise<void>;
	/** Adherirse o no a un feriado (predeterminado o cargado a mano) */
	cambiarAdhesion(dia: DiaEspecial, adherido: boolean): Promise<void>;
	/** Solo para los cargados a mano: los predeterminados no se borran */
	eliminarDiaEspecial(id: string): Promise<void>;
}

// ─── Helpers internos ─────────────────────────────────────────────────────────

const uidActual = () => auth.currentUser?.uid ?? "desconocido";

export const aDate = (v: unknown): Date | null =>
	v instanceof Timestamp ? v.toDate() : null;

const numeroONull = (v: unknown) =>
	typeof v === "number" && Number.isFinite(v) ? v : null;

/** Una entrada del historial de un registro: qué cambió, con motivo, quién y cuándo */
export const cambio = (
	campo: string,
	antes: unknown,
	despues: unknown,
	motivo: string,
) => ({
	campo,
	antes: antes ?? null,
	despues: despues ?? null,
	motivo,
	por: uidActual(),
	en: Timestamp.now(), // serverTimestamp() no funciona dentro de arrays
});

export const historialDesde = (raw: unknown): CambioHistorial[] =>
	Array.isArray(raw)
		? raw.map((h: DocumentData) => ({
				campo: String(h.campo ?? ""),
				antes: h.antes ?? null,
				despues: h.despues ?? null,
				motivo: String(h.motivo ?? ""),
				por: String(h.por ?? ""),
				en: aDate(h.en) ?? new Date(0),
			}))
		: [];

const dniODigitos = (v: unknown) =>
	typeof v === "string" && v.replace(/\D/g, "") ? v.replace(/\D/g, "") : null;

/** Secretaria: doc de `Personal` (+ precio por hora de `PersonalLiquidacion`) */
export const aSecretaria = (
	id: string,
	d: DocumentData,
	precioHora: number | null = null,
): Persona => ({
	id,
	nombre: d.nombre ?? "",
	apellido: d.apellido ?? "",
	email: d.email ?? "",
	dni: dniODigitos(d.dni),
	rol: "secretaria",
	activo: d.activo !== false,
	llaveroUid: d.llaveroUid ?? null,
	jornadaAbiertaId: d.jornadaAbiertaId ?? null,
	precioHora,
});

/** Profesora: doc de `Teachers/{uid}` */
export const aProfesora = (id: string, d: DocumentData): Persona => ({
	id,
	nombre: d.nombre ?? "",
	apellido: d.apellido ?? "",
	email: d.email ?? "",
	dni: dniODigitos(d.dni),
	rol: "profesora",
	activo: d.activo !== false,
	llaveroUid: d.llaveroUid ?? null,
	jornadaAbiertaId: null,
	precioHora: null,
	telefono: d.telefono ?? "",
	titulo: d.titulo ?? "",
	cursoIds: Array.isArray(d.cursosAsignados) ? d.cursosAsignados : [],
});

/**
 * Curso del instituto + titulares + datos de pago.
 * `liq` solo llega si se leyó con `conLiquidacion`. Los alumnos quedan en null:
 * dependen del mes (conAlumnosDelMes).
 */
export const aCurso = (
	id: string,
	d: DocumentData,
	titulares: { persona: Persona; dias: DiaSemana[] | null }[],
	liq: DocumentData | null,
): Curso => {
	const { horarios, diasDeClase, sinInterpretar } = interpretarHorarios(d.horarios);
	const { fechaInicio, fechaFin } = vigenciaDelCurso(d);
	const porcentajes: Record<string, number> =
		liq?.porcentajes && typeof liq.porcentajes === "object"
			? Object.fromEntries(
					Object.entries(liq.porcentajes as Record<string, unknown>).filter(
						(e): e is [string, number] => typeof e[1] === "number",
					),
				)
			: {};
	return {
		id,
		nombre: d.nombre ?? "",
		ciclo: cicloDelDoc(d),
		activo: (d.active ?? d.activo) !== false,
		profesoraIds: titulares.map((t) => t.persona.id),
		profesoraNombres: titulares.map((t) => nombreCompleto(t.persona)),
		diasPorProfesora: Object.fromEntries(titulares.map((t) => [t.persona.id, t.dias])),
		horarios,
		fechaInicio,
		fechaFin,
		cantidadAlumnos: null,
		montoFijo: numeroONull(liq?.montoFijo),
		porcentajes,
		horariosSinInterpretar: sinInterpretar,
		diasDeClase,
	};
};

export const aJornada = (id: string, d: DocumentData): Jornada => ({
	id,
	personalId: d.personalId,
	personalNombre: d.personalNombre ?? "",
	fecha: d.fecha,
	entrada: aDate(d.entrada) ?? new Date(0),
	salida: aDate(d.salida),
	minutos: d.minutos ?? null,
	incompleta: d.incompleta === true,
	estado: d.estado === "Anulada" ? "Anulada" : "Activa",
	origen: d.origen === "manual" ? "manual" : "fichada",
	fueOffline: d.fueOffline === true,
	historial: historialDesde(d.historial),
	fichadaEntradaId: typeof d.fichadaEntradaId === "string" ? d.fichadaEntradaId : null,
	fichadaSalidaId: typeof d.fichadaSalidaId === "string" ? d.fichadaSalidaId : null,
});

export const aClase = (id: string, d: DocumentData): ClaseDictada => ({
	id,
	cursoId: d.cursoId,
	cursoNombre: d.cursoNombre ?? "",
	fecha: d.fecha,
	horaInicio: d.horaInicio,
	horaFin: d.horaFin,
	profesoraDictoId: d.profesoraDictoId,
	profesoraDictoNombre: d.profesoraDictoNombre ?? "",
	esReemplazo: d.esReemplazo === true,
	titularIds: d.titularIds ?? [],
	llegada: aDate(d.llegada),
	minutosTarde: d.minutosTarde ?? null,
	estado: d.estado === "Anulada" ? "Anulada" : "Activa",
	contarIgual: d.contarIgual === true,
	origen: d.origen === "manual" ? "manual" : "fichada",
	fueOffline: d.fueOffline === true,
	historial: historialDesde(d.historial),
});

export const aDiaEspecial = (id: string, d: DocumentData): DiaEspecial => ({
	id,
	fecha: d.fecha,
	descripcion: d.descripcion ?? "",
	todoElDia: d.todoElDia !== false,
	desde: d.desde ?? null,
	hasta: d.hasta ?? null,
	cursoIds: d.cursoIds ?? [],
	// Docs anteriores a los feriados: eran días del instituto sin clases
	tipo: d.tipo === "feriado" ? "feriado" : "instituto",
	cerrado: d.cerrado === true,
	sinClases: d.sinClases !== false,
	adherido: d.adherido !== false,
	predeterminado: d.predeterminado === true,
});

const porNombre = (a: Persona, b: Persona) =>
	nombreCompleto(a).localeCompare(nombreCompleto(b));

/**
 * Combina varias suscripciones: llama a `emitir` recién cuando llegaron todas
 * las partes, y de nuevo con cada cambio.
 */
function combinar(partes: number, emitir: () => void) {
	const listas = new Set<string>();
	return (parte: string) => {
		listas.add(parte);
		if (listas.size >= partes) emitir();
	};
}

// ─── Implementación Firestore ─────────────────────────────────────────────────

export const repositorioFirestore: RepositorioCarga = {
	suscribirPersonal(cb, onError, opciones = {}) {
		const conLiq = opciones.conLiquidacion === true;
		let secretarias: { id: string; d: DocumentData }[] = [];
		let profesoras: Persona[] = [];
		// PersonalLiquidacion por id (solo director): precio por hora y datos bancarios
		let liquidacion = new Map<string, DocumentData>();

		// Los datos bancarios van solo si se leyó PersonalLiquidacion
		const conBancarios = (p: Persona): Persona =>
			conLiq ? { ...p, datosBancarios: leerDatosBancarios(liquidacion.get(p.id)) } : p;

		// Una secretaria que también es profesora (mismo id en Personal y Teachers) es UNA
		// persona: aparece como secretaria, con tambienProfesora y sus cursos
		const emitir = () => {
			const docentes = new Map(profesoras.map((p) => [p.id, p]));
			const lista = secretarias.map(({ id, d }) => {
				const s = aSecretaria(id, d, numeroONull(liquidacion.get(id)?.precioHora));
				const docente = docentes.get(id);
				if (!docente) return s;
				docentes.delete(id);
				return {
					...s,
					tambienProfesora: docente.activo,
					cursoIds: docente.cursoIds,
					telefono: docente.telefono,
					titulo: docente.titulo,
				};
			});
			cb([...lista, ...docentes.values()].map(conBancarios).sort(porNombre));
		};
		const listo = combinar(conLiq ? 3 : 2, emitir);
		const fallo = (e: Error) => onError?.(e);

		const unsubs = [
			onSnapshot(
				collection(db, COL.personal),
				(snap) => {
					secretarias = snap.docs.map((d) => ({ id: d.id, d: d.data() }));
					listo("personal");
				},
				fallo,
			),
			onSnapshot(
				collection(db, COL.teachers),
				(snap) => {
					profesoras = snap.docs.map((d) => aProfesora(d.id, d.data()));
					listo("teachers");
				},
				fallo,
			),
		];
		if (conLiq) {
			unsubs.push(
				onSnapshot(
					collection(db, COL.personalLiquidacion),
					(snap) => {
						liquidacion = new Map(snap.docs.map((d) => [d.id, d.data()]));
						listo("precios");
					},
					fallo,
				),
			);
		}
		return () => unsubs.forEach((u) => u());
	},

	suscribirCursos(cb, onError, opciones = {}) {
		const conLiq = opciones.conLiquidacion === true;
		let cursos: { id: string; d: DocumentData }[] = [];
		let teachers: { persona: Persona; cursos: string[]; diasAsignados: unknown }[] = [];
		let liquidaciones = new Map<string, DocumentData>();

		const emitir = () => {
			const lista = cursos.map(({ id, d }) => {
				const titulares = teachers
					.filter((t) => t.cursos.includes(id))
					.sort((a, b) => porNombre(a.persona, b.persona))
					.map((t) => ({ persona: t.persona, dias: leerDiasAsignados(t.diasAsignados, id) }));
				return aCurso(
					id,
					d,
					titulares,
					conLiq ? (liquidaciones.get(id) ?? null) : null,
				);
			});
			cb(lista.sort((a, b) => a.nombre.localeCompare(b.nombre)));
		};
		const listo = combinar(conLiq ? 3 : 2, emitir);
		const fallo = (e: Error) => onError?.(e);

		const unsubs = [
			onSnapshot(
				collection(db, COL.cursos),
				(snap) => {
					cursos = snap.docs.map((d) => ({ id: d.id, d: d.data() }));
					listo("cursos");
				},
				fallo,
			),
			onSnapshot(
				collection(db, COL.teachers),
				(snap) => {
					teachers = snap.docs.map((d) => ({
						persona: aProfesora(d.id, d.data()),
						cursos: Array.isArray(d.data().cursosAsignados)
							? d.data().cursosAsignados
							: [],
						diasAsignados: d.data().diasAsignados,
					}));
					listo("teachers");
				},
				fallo,
			),
		];
		if (conLiq) {
			unsubs.push(
				onSnapshot(
					collection(db, COL.cursosLiquidacion),
					(snap) => {
						liquidaciones = new Map(snap.docs.map((d) => [d.id, d.data()]));
						listo("liquidaciones");
					},
					fallo,
				),
			);
		}
		return () => unsubs.forEach((u) => u());
	},

	suscribirAlumnosDelMes,

	async guardarPersona(datos, existente) {
		const email = datos.email.trim().toLowerCase();
		const dni = (datos.dni ?? "").replace(/\D/g, "") || null;

		if (existente && existente.rol !== datos.rol) {
			throw new Error(
				"No se puede cambiar el rol de una persona ya cargada. Dala de baja y cargala de nuevo con el rol correcto.",
			);
		}

		// ── Profesoras: viven en Teachers (cuenta del portal docente) ──
		if (datos.rol === "profesora") {
			if (!existente) {
				await crearCuentaProfesor({
					nombre: datos.nombre,
					apellido: datos.apellido,
					email,
					dni,
					telefono: datos.telefono,
					titulo: datos.titulo,
				});
				return;
			}
			if (email !== existente.email.trim().toLowerCase()) {
				throw new Error(
					"El email de una profesora es el de su cuenta del portal docente: no se puede cambiar desde acá.",
				);
			}
			const batch = writeBatch(db);
			batch.update(doc(db, COL.teachers, existente.id), {
				nombre: datos.nombre.trim(),
				apellido: datos.apellido.trim(),
				dni: dni ?? "",
				telefono: (datos.telefono ?? "").trim(),
				titulo: (datos.titulo ?? "").trim(),
				activo: datos.activo,
				actualizadoEn: serverTimestamp(),
			});
			await batch.commit();
			return;
		}

		// ── Secretarias: Personal/{uid de su cuenta del panel (Admins)} ──
		if (existente && email !== existente.email.trim().toLowerCase()) {
			throw new Error(
				"El email de una secretaria es el de su cuenta del panel: no se puede cambiar desde acá.",
			);
		}
		const mismos = await getDocs(
			query(collection(db, COL.personal), where("email", "==", email)),
		);
		if (mismos.docs.some((d) => d.id !== existente?.id)) {
			throw new Error("Ya hay otra persona cargada con ese email.");
		}

		const base = {
			nombre: datos.nombre.trim(),
			apellido: datos.apellido.trim(),
			email,
			dni,
			rol: "secretaria",
			activo: datos.activo,
			actualizadoEn: serverTimestamp(),
		};
		if (existente) {
			const batch = writeBatch(db);
			batch.update(doc(db, COL.personal, existente.id), base);
			// Si también es profesora, su doc de Teachers tiene los mismos datos
			if (existente.cursoIds !== undefined)
				batch.update(doc(db, COL.teachers, existente.id), {
					nombre: base.nombre,
					apellido: base.apellido,
					dni: dni ?? "",
					...(existente.tambienProfesora ? { activo: datos.activo } : {}),
					actualizadoEn: serverTimestamp(),
				});
			await batch.commit();
			return;
		}
		// Nueva: primero la cuenta del panel, y su registro con el mismo id.
		// Si esto último fallara, la cuenta aparece en "Traer secretarias del panel".
		const uid = await crearCuentaSecretario({
			nombre: datos.nombre,
			apellido: datos.apellido,
			email,
		});
		const batch = writeBatch(db);
		batch.set(doc(db, COL.personal, uid), {
			...base,
			llaveroUid: null,
			jornadaAbiertaId: null,
			ultimaFichadaEn: null,
			creadoEn: serverTimestamp(),
		});
		await batch.commit();
	},

	async cuentasDeSecretarias() {
		const snap = await getDocs(
			query(collection(db, COL.admins), where("rol", "==", "secretario")),
		);
		return snap.docs
			.map((d) => {
				const data = d.data();
				return {
					uid: d.id,
					...separarNombre(data),
					email: String(data.email ?? "").trim().toLowerCase(),
					activo: data.activo !== false,
				};
			})
			.sort((a, b) =>
				`${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`, "es"),
			);
	},

	async traerSecretariasDelPanel(cuentas) {
		const yaEstan = new Set((await getDocs(collection(db, COL.personal))).docs.map((d) => d.id));
		const nuevas = cuentas.filter((c) => !yaEstan.has(c.uid));
		if (nuevas.length === 0) return 0;
		const batch = writeBatch(db);
		nuevas.forEach((c) =>
			batch.set(doc(db, COL.personal, c.uid), {
				nombre: c.nombre.trim(),
				apellido: c.apellido.trim(),
				email: c.email.trim().toLowerCase(),
				dni: null,
				rol: "secretaria",
				activo: c.activo,
				llaveroUid: null,
				jornadaAbiertaId: null,
				ultimaFichadaEn: null,
				creadoEn: serverTimestamp(),
				actualizadoEn: serverTimestamp(),
			}),
		);
		await batch.commit();
		return nuevas.length;
	},

	async cambiarActivoPersona(persona, activo) {
		const col = persona.rol === "profesora" ? COL.teachers : COL.personal;
		const batch = writeBatch(db);
		batch.update(doc(db, col, persona.id), {
			activo,
			actualizadoEn: serverTimestamp(),
		});
		// Secretaria que también es profesora: las dos partes juntas
		if (persona.rol === "secretaria" && persona.tambienProfesora)
			batch.update(doc(db, COL.teachers, persona.id), {
				activo,
				actualizadoEn: serverTimestamp(),
			});
		await batch.commit();
	},

	async hacerTambienProfesora(persona) {
		if (persona.rol !== "secretaria")
			throw new Error("Solo una secretaria se puede sumar como profesora.");
		const ref = doc(db, COL.teachers, persona.id);
		const existente = await getDoc(ref);
		const batch = writeBatch(db);
		if (existente.exists()) {
			batch.update(ref, {
				nombre: persona.nombre.trim(),
				apellido: persona.apellido.trim(),
				dni: persona.dni ?? "",
				activo: true,
				actualizadoEn: serverTimestamp(),
			});
		} else {
			// Los mismos campos que crearCuentaProfesor, pero sin crear otra cuenta
			batch.set(ref, {
				email: persona.email.trim().toLowerCase(),
				nombre: persona.nombre.trim(),
				apellido: persona.apellido.trim(),
				dni: persona.dni ?? "",
				telefono: "",
				titulo: "",
				activo: true,
				cursosAsignados: [],
				creadoEn: serverTimestamp(),
			});
		}
		auditar(batch, {
			accion: "hacer_tambien_profesora",
			coleccion: COL.teachers,
			docId: persona.id,
			motivo: null,
			detalle: { nombre: nombreCompleto(persona) },
		});
		await batch.commit();
	},

	async guardarPreciosHora(cambios) {
		if (cambios.length === 0) return;
		const batch = writeBatch(db);
		cambios.forEach(({ personalId, precioHora }) =>
			batch.set(
				doc(db, COL.personalLiquidacion, personalId),
				{ precioHora, actualizadoEn: serverTimestamp(), actualizadoPor: uidActual() },
				{ merge: true },
			),
		);
		await batch.commit();
	},

	async guardarDatosBancarios(cambios) {
		if (cambios.length === 0) return;
		const batch = writeBatch(db);
		cambios.forEach(({ personalId, datos }) =>
			batch.set(
				doc(db, COL.personalLiquidacion, personalId),
				{
					alias: datos.alias,
					cbu: datos.cbu,
					actualizadoEn: serverTimestamp(),
					actualizadoPor: uidActual(),
				},
				{ merge: true },
			),
		);
		await batch.commit();
	},

	async guardarLiquidacionCurso(curso, datos) {
		const batch = writeBatch(db);
		batch.set(doc(db, COL.cursosLiquidacion, curso.id), {
			montoFijo: datos.montoFijo,
			// (la cantidad de alumnos ya no se guarda: sale de las cuotas de cada mes;
			// este set sin merge borra la corrección manual vieja, si quedó)
			// Solo de las profesoras que quedan como titulares
			porcentajes: Object.fromEntries(
				datos.profesoraIds.flatMap((pid) =>
					datos.porcentajes[pid] === undefined ? [] : [[pid, datos.porcentajes[pid]]],
				),
			),
			actualizadoEn: serverTimestamp(),
			actualizadoPor: uidActual(),
		});

		// Profesoras del curso: es la misma asignación que se ve en Configuración →
		// Gestionar profesores. Los días de cada una van en Teachers.diasAsignados.{cursoId}
		const antes = new Set(curso.profesoraIds);
		const despues = new Set(datos.profesoraIds);
		const conDias = curso.diasDeClase.length > 0;
		despues.forEach((pid) => {
			const dias = datos.diasPorProfesora[pid];
			const diasCambiaron =
				conDias &&
				!!dias &&
				JSON.stringify([...dias].sort()) !==
					JSON.stringify(curso.diasPorProfesora[pid] ?? null);
			if (antes.has(pid) && !diasCambiaron) return;
			const ref = doc(db, COL.teachers, pid);
			const campoDias = new FieldPath("diasAsignados", curso.id);
			const valorDias = conDias && dias ? [...dias].sort((a, b) => a - b) : deleteField();
			if (antes.has(pid)) batch.update(ref, campoDias, valorDias);
			else batch.update(ref, "cursosAsignados", arrayUnion(curso.id), campoDias, valorDias);
		});
		antes.forEach((pid) => {
			if (!despues.has(pid))
				batch.update(
					doc(db, COL.teachers, pid),
					"cursosAsignados",
					arrayRemove(curso.id),
					new FieldPath("diasAsignados", curso.id),
					deleteField(),
				);
		});
		await batch.commit();
	},

	async asignarCursoAProfesora(profesoraId, cursoId) {
		const batch = writeBatch(db);
		batch.update(doc(db, COL.teachers, profesoraId), {
			cursosAsignados: arrayUnion(cursoId),
		});
		await batch.commit();
	},

	async quitarCursoAProfesora(profesoraId, cursoId) {
		const batch = writeBatch(db);
		batch.update(
			doc(db, COL.teachers, profesoraId),
			"cursosAsignados",
			arrayRemove(cursoId),
			new FieldPath("diasAsignados", cursoId),
			deleteField(),
		);
		await batch.commit();
	},

	suscribirConfiguracion(cb, onError) {
		const porDefecto = { fechaInicio: FECHA_INICIO_POR_DEFECTO, guardada: false };
		return onSnapshot(
			doc(db, COL.configuracion, "general"),
			(snap) => {
				const f = snap.exists() ? snap.data().fechaInicio : null;
				cb(
					typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f)
						? { fechaInicio: f, guardada: true }
						: porDefecto,
				);
			},
			(e) => {
				// Sin permiso (reglas viejas) o sin conexión: se sigue con la fecha por defecto
				cb(porDefecto);
				onError?.(e);
			},
		);
	},

	async guardarFechaInicio(fecha) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error("Elegí una fecha válida.");
		const batch = writeBatch(db);
		batch.set(
			doc(db, COL.configuracion, "general"),
			{ fechaInicio: fecha, actualizadoEn: serverTimestamp(), actualizadoPor: uidActual() },
			{ merge: true },
		);
		await batch.commit();
	},

	suscribirRegistrosDelDia(fecha, cb, onError) {
		let jornadas: Jornada[] = [];
		let clases: ClaseDictada[] = [];
		const listo = combinar(2, () => cb({ jornadas, clases }));

		const unsubJ = onSnapshot(
			query(collection(db, COL.jornadas), where("fecha", "==", fecha)),
			(snap) => {
				jornadas = snap.docs
					.map((d) => aJornada(d.id, d.data()))
					.sort((a, b) => a.entrada.getTime() - b.entrada.getTime());
				listo("jornadas");
			},
			(e) => onError?.(e),
		);
		const unsubC = onSnapshot(
			query(collection(db, COL.clasesDictadas), where("fecha", "==", fecha)),
			(snap) => {
				clases = snap.docs
					.map((d) => aClase(d.id, d.data()))
					.sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
				listo("clases");
			},
			(e) => onError?.(e),
		);
		return () => {
			unsubJ();
			unsubC();
		};
	},

	async crearJornadaManual({ persona, fecha, entrada, salida, motivo }, extra) {
		const e = fechaHoraAR(fecha, entrada);
		const s = fechaHoraAR(fecha, salida);
		if (s <= e) throw new Error("La salida tiene que ser posterior a la entrada.");

		const batch = writeBatch(db);
		const ref = doc(collection(db, COL.jornadas));
		batch.set(ref, {
			personalId: persona.id,
			personalNombre: nombreCompleto(persona),
			fecha,
			entrada: Timestamp.fromDate(e),
			salida: Timestamp.fromDate(s),
			minutos: minutosEntre(e, s),
			incompleta: false,
			estado: "Activa",
			origen: "manual",
			fueOffline: false,
			historial: [cambio("creacion", null, `${entrada} – ${salida}`, motivo)],
			creadoEn: serverTimestamp(),
			actualizadoEn: serverTimestamp(),
		});
		auditar(batch, {
			accion: "crear_jornada",
			coleccion: COL.jornadas,
			docId: ref.id,
			motivo,
			detalle: { personalId: persona.id, fecha, entrada, salida },
		});
		extra?.(batch);
		await batch.commit();
	},

	async editarJornada(jornada, { entrada, salida }, motivo, extra) {
		const e = fechaHoraAR(jornada.fecha, entrada);
		const s = salida ? fechaHoraAR(jornada.fecha, salida) : null;
		if (s && s <= e)
			throw new Error("La salida tiene que ser posterior a la entrada.");

		const cambios = [];
		const entradaAntes = horaAR(jornada.entrada);
		const salidaAntes = jornada.salida ? horaAR(jornada.salida) : null;
		if (entradaAntes !== entrada)
			cambios.push(cambio("entrada", entradaAntes, entrada, motivo));
		if (salidaAntes !== salida)
			cambios.push(cambio("salida", salidaAntes, salida, motivo));
		if (cambios.length === 0) throw new Error("No hay cambios para guardar.");

		const batch = writeBatch(db);
		batch.update(doc(db, COL.jornadas, jornada.id), {
			entrada: Timestamp.fromDate(e),
			salida: s ? Timestamp.fromDate(s) : null,
			minutos: s ? minutosEntre(e, s) : null,
			incompleta: false, // ya la revisaron
			historial: arrayUnion(...cambios),
			actualizadoEn: serverTimestamp(),
		});
		auditar(batch, {
			accion: "editar_jornada",
			coleccion: COL.jornadas,
			docId: jornada.id,
			motivo,
			detalle: {
				personalId: jornada.personalId,
				fecha: jornada.fecha,
				entradaAntes,
				entrada,
				salidaAntes,
				salida,
			},
		});

		// Si era la jornada abierta de la secretaria y ahora tiene salida, se cierra
		if (s) {
			const pRef = doc(db, COL.personal, jornada.personalId);
			const pSnap = await getDoc(pRef);
			if (pSnap.exists() && pSnap.data().jornadaAbiertaId === jornada.id) {
				batch.update(pRef, {
					jornadaAbiertaId: null,
					actualizadoEn: serverTimestamp(),
				});
			}
		}
		extra?.(batch);
		await batch.commit();
	},

	async anularJornada(jornada, motivo, extra) {
		const batch = writeBatch(db);
		batch.update(doc(db, COL.jornadas, jornada.id), {
			estado: "Anulada",
			historial: arrayUnion(cambio("estado", "Activa", "Anulada", motivo)),
			actualizadoEn: serverTimestamp(),
		});
		auditar(batch, {
			accion: "anular_jornada",
			coleccion: COL.jornadas,
			docId: jornada.id,
			motivo,
			detalle: { personalId: jornada.personalId, fecha: jornada.fecha },
		});
		const pRef = doc(db, COL.personal, jornada.personalId);
		const pSnap = await getDoc(pRef);
		if (pSnap.exists() && pSnap.data().jornadaAbiertaId === jornada.id) {
			batch.update(pRef, {
				jornadaAbiertaId: null,
				actualizadoEn: serverTimestamp(),
			});
		}
		extra?.(batch);
		await batch.commit();
	},

	async crearClaseManual({ curso, fecha, horaInicio, horaFin, profesora, motivo }, extra) {
		if (horaFin <= horaInicio)
			throw new Error("La hora de fin tiene que ser posterior al inicio.");

		const id = idClaseDictada(curso.id, fecha, horaInicio);
		const ref = doc(db, COL.clasesDictadas, id);
		const existente = await getDoc(ref);
		if (existente.exists() && existente.data().estado !== "Anulada") {
			throw new Error(
				"Ya hay una clase registrada en ese horario. Editala desde la lista.",
			);
		}

		// Titulares de ese día: si la da otra (aunque sea profesora del curso), es reemplazo
		const titularIds = titularesDelDia(curso, diaSemanaDeFecha(fecha));
		const esReemplazo = !titularIds.includes(profesora.id);
		const datos = {
			cursoId: curso.id,
			cursoNombre: curso.nombre,
			fecha,
			horaInicio,
			horaFin,
			profesoraDictoId: profesora.id,
			profesoraDictoNombre: nombreCompleto(profesora),
			esReemplazo,
			titularIds,
			llegada: null,
			minutosTarde: null,
			estado: "Activa",
			contarIgual: false,
			origen: "manual",
			fueOffline: false,
			actualizadoEn: serverTimestamp(),
		};

		const batch = writeBatch(db);
		if (existente.exists()) {
			// Estaba anulada: se reactiva conservando el historial
			batch.update(ref, {
				...datos,
				historial: arrayUnion(
					cambio("estado", "Anulada", "Activa", motivo),
					cambio(
						"profesoraDicto",
						existente.data().profesoraDictoNombre ?? null,
						datos.profesoraDictoNombre,
						motivo,
					),
				),
			});
		} else {
			batch.set(ref, {
				...datos,
				historial: [
					cambio("creacion", null, datos.profesoraDictoNombre, motivo),
				],
				creadoEn: serverTimestamp(),
			});
		}
		auditar(batch, {
			accion: "registrar_clase",
			coleccion: COL.clasesDictadas,
			docId: id,
			motivo,
			detalle: { profesoraId: profesora.id, esReemplazo, fecha, horaInicio },
		});
		extra?.(batch);
		await batch.commit();
	},

	async anularClaseEnSuTurno({ curso, fecha, horaInicio, horaFin, profesora, motivo }, extra) {
		const id = idClaseDictada(curso.id, fecha, horaInicio);
		const ref = doc(db, COL.clasesDictadas, id);
		if ((await getDoc(ref)).exists())
			throw new Error("Esta clase ya tiene un registro guardado. Editala desde el calendario.");
		const titularIds = titularesDelDia(curso, diaSemanaDeFecha(fecha));
		const batch = writeBatch(db);
		batch.set(ref, {
			cursoId: curso.id,
			cursoNombre: curso.nombre,
			fecha,
			horaInicio,
			horaFin,
			profesoraDictoId: profesora.id,
			profesoraDictoNombre: nombreCompleto(profesora),
			esReemplazo: !titularIds.includes(profesora.id),
			titularIds,
			llegada: null,
			minutosTarde: null,
			estado: "Anulada",
			contarIgual: false,
			origen: "manual",
			fueOffline: false,
			historial: [cambio("estado", "Dada en su turno", "Anulada", motivo)],
			creadoEn: serverTimestamp(),
			actualizadoEn: serverTimestamp(),
		});
		auditar(batch, {
			accion: "anular_clase_en_su_turno",
			coleccion: COL.clasesDictadas,
			docId: id,
			motivo,
			detalle: { profesoraId: profesora.id, fecha, horaInicio },
		});
		extra?.(batch);
		await batch.commit();
	},

	async editarClase(clase, { profesora, contarIgual, titularIds }, motivo, extra) {
		const cambios = [];
		const update: Record<string, unknown> = {};
		if (profesora.id !== clase.profesoraDictoId) {
			const nombre = nombreCompleto(profesora);
			cambios.push(
				cambio("profesoraDicto", clase.profesoraDictoNombre, nombre, motivo),
			);
			update.profesoraDictoId = profesora.id;
			update.profesoraDictoNombre = nombre;
			const titulares = titularIds ?? clase.titularIds;
			update.esReemplazo = !titulares.includes(profesora.id);
			if (titularIds) update.titularIds = titularIds;
		}
		if (contarIgual !== clase.contarIgual) {
			cambios.push(
				cambio("contarIgual", clase.contarIgual, contarIgual, motivo),
			);
			update.contarIgual = contarIgual;
		}
		if (cambios.length === 0) throw new Error("No hay cambios para guardar.");

		const batch = writeBatch(db);
		batch.update(doc(db, COL.clasesDictadas, clase.id), {
			...update,
			historial: arrayUnion(...cambios),
			actualizadoEn: serverTimestamp(),
		});
		auditar(batch, {
			accion: "editar_clase",
			coleccion: COL.clasesDictadas,
			docId: clase.id,
			motivo,
			detalle: {
				profesoraAntes: clase.profesoraDictoId,
				profesora: profesora.id,
				contarIgual,
			},
		});
		extra?.(batch);
		await batch.commit();
	},

	async anularClase(clase, motivo, extra) {
		const batch = writeBatch(db);
		batch.update(doc(db, COL.clasesDictadas, clase.id), {
			estado: "Anulada",
			historial: arrayUnion(cambio("estado", "Activa", "Anulada", motivo)),
			actualizadoEn: serverTimestamp(),
		});
		auditar(batch, {
			accion: "anular_clase",
			coleccion: COL.clasesDictadas,
			docId: clase.id,
			motivo,
			detalle: { profesoraId: clase.profesoraDictoId, fecha: clase.fecha },
		});
		extra?.(batch);
		await batch.commit();
	},

	// ── Feriados y días especiales ─────────────────────────────────────────────

	suscribirDiasEspeciales(anio, cb, onError) {
		return onSnapshot(
			query(
				collection(db, COL.diasEspeciales),
				where("fecha", ">=", `${anio}-01-01`),
				where("fecha", "<=", `${anio}-12-31`),
			),
			(snap) => cb(snap.docs.map((d) => aDiaEspecial(d.id, d.data()))),
			(e) => onError?.(e),
		);
	},

	async guardarDiaEspecial(datos, id) {
		const base = {
			fecha: datos.fecha,
			descripcion: datos.descripcion.trim(),
			tipo: datos.tipo,
			cerrado: datos.cerrado,
			sinClases: datos.sinClases,
			actualizadoEn: serverTimestamp(),
		};
		const batch = writeBatch(db);
		const ref = id ? doc(db, COL.diasEspeciales, id) : doc(collection(db, COL.diasEspeciales));
		auditar(batch, {
			accion: id ? "editar_dia_especial" : "crear_dia_especial",
			coleccion: COL.diasEspeciales,
			docId: ref.id,
			detalle: { fecha: datos.fecha, descripcion: datos.descripcion.trim() },
		});
		if (id) {
			// update: conserva horario parcial y cursos si el doc los tenía
			batch.update(ref, base);
		} else {
			batch.set(ref, {
				...base,
				todoElDia: true,
				desde: null,
				hasta: null,
				cursoIds: [],
				adherido: true,
				predeterminado: false,
				creadoPor: uidActual(),
				creadoEn: serverTimestamp(),
			});
		}
		await batch.commit();
	},

	async cambiarAdhesion(dia, adherido) {
		const ref = doc(db, COL.diasEspeciales, dia.id);
		const batch = writeBatch(db);
		if (dia.predeterminado) {
			// El doc guarda la decisión sobre el feriado calculado en código
			batch.set(
				ref,
				{
					fecha: dia.fecha,
					descripcion: dia.descripcion,
					todoElDia: true,
					desde: null,
					hasta: null,
					cursoIds: [],
					tipo: "feriado",
					cerrado: dia.cerrado,
					sinClases: dia.sinClases,
					adherido,
					predeterminado: true,
					actualizadoPor: uidActual(),
					actualizadoEn: serverTimestamp(),
				},
				{ merge: true },
			);
		} else {
			batch.update(ref, { adherido, actualizadoEn: serverTimestamp() });
		}
		auditar(batch, {
			accion: adherido ? "adherir_feriado" : "no_adherir_feriado",
			coleccion: COL.diasEspeciales,
			docId: dia.id,
			detalle: { fecha: dia.fecha, descripcion: dia.descripcion },
		});
		await batch.commit();
	},

	async eliminarDiaEspecial(id) {
		const batch = writeBatch(db);
		batch.delete(doc(db, COL.diasEspeciales, id));
		auditar(batch, { accion: "eliminar_dia_especial", coleccion: COL.diasEspeciales, docId: id });
		await batch.commit();
	},
};
