/**
 * Pedidos de las secretarias para cargar o corregir asistencias (Confirmaciones).
 *
 * Las secretarias no escriben jornadas ni clases a mano: lo que cargan, editan o anulan
 * se guarda como pedido en `SolicitudesAsistencia` y no cuenta para nada hasta que el
 * director lo aprueba en Registro de Asistencias → Confirmaciones. Lo normal es fichar
 * con los llaveros. Los feriados y días especiales siguen siendo directos.
 *
 * - Las pantallas son las mismas: Carga de datos → Registro y el modal de clase del
 *   calendario reciben `repositorioConConfirmacion`, que en vez de escribir crea el pedido.
 * - Al aprobar, el cambio se aplica con las mismas funciones del repositorio, y el pedido
 *   se marca aprobado en el mismo lote (o se guardan los dos o ninguno). En el historial
 *   del registro queda "Pedido por <secretaria>: <motivo>", hecho por el director.
 * - Si el registro cambió desde que se pidió (lo fichó el llavero, alguien lo editó), la
 *   aprobación no pisa nada: avisa y el director lo rechaza o lo revisa.
 * - La secretaria puede cancelar sus pedidos pendientes.
 */
import {
	Timestamp,
	collection,
	doc,
	getDoc,
	getDocs,
	limit,
	onSnapshot,
	orderBy,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	type DocumentData,
	type WriteBatch,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebaseConfig";
import { diaSemanaDeFecha, fechaHoraAR, horaAR } from "./fechas";
import { aClase, aJornada, COL, type RepositorioCarga } from "./repositorio";
import { titularesDelDia } from "./titulares";
import { idClaseDictada, nombreCompleto, type Curso, type Persona } from "./tipos";

export const COL_SOLICITUDES = "SolicitudesAsistencia";

// ─── Tipos ────────────────────────────────────────────────────────────────────

export type EstadoSolicitud = "Pendiente" | "Aprobada" | "Rechazada" | "Cancelada";

/** Lo que se pide, con todo lo necesario para mostrarlo y aplicarlo */
export type DatosSolicitud =
	| {
			tipo: "crear_jornada";
			personaId: string;
			personaNombre: string;
			entrada: string; // "HH:MM"
			salida: string;
	  }
	| {
			tipo: "editar_jornada";
			jornadaId: string;
			personaId: string;
			personaNombre: string;
			antes: { entrada: string; salida: string | null };
			despues: { entrada: string; salida: string | null };
	  }
	| {
			tipo: "anular_jornada";
			jornadaId: string;
			personaId: string;
			personaNombre: string;
			antes: { entrada: string; salida: string | null };
	  }
	| {
			tipo: "crear_clase";
			cursoId: string;
			cursoNombre: string;
			horaInicio: string;
			horaFin: string;
			profesoraId: string;
			profesoraNombre: string;
			titularNombres: string[];
			esReemplazo: boolean;
	  }
	| {
			tipo: "editar_clase";
			claseId: string;
			cursoId: string;
			cursoNombre: string;
			horaInicio: string;
			horaFin: string;
			titularNombres: string[];
			antes: { profesoraId: string; profesoraNombre: string; contarIgual: boolean };
			despues: { profesoraId: string; profesoraNombre: string; contarIgual: boolean };
			esReemplazo: boolean;
	  }
	| {
			tipo: "anular_clase";
			claseId: string;
			cursoId: string;
			cursoNombre: string;
			horaInicio: string;
			horaFin: string;
			profesoraId: string;
			profesoraNombre: string;
	  }
	| {
			/** Clase "dada en su turno" (secretaria que también es profesora) que no la dio */
			tipo: "anular_clase_en_su_turno";
			cursoId: string;
			cursoNombre: string;
			horaInicio: string;
			horaFin: string;
			profesoraId: string;
			profesoraNombre: string;
	  };

export type TipoSolicitud = DatosSolicitud["tipo"];

export interface Solicitud {
	id: string;
	/** "YYYY-MM-DD": el día de la jornada o la clase */
	fecha: string;
	/** Qué registro toca (jornada, clase o persona + día): para no pedir dos veces lo mismo */
	clave: string;
	datos: DatosSolicitud;
	motivo: string;
	estado: EstadoSolicitud;
	solicitadaPor: { uid: string; email: string | null; nombre: string };
	creadaEn: Date | null;
	resueltaPor: { uid: string; nombre: string } | null;
	resueltaEn: Date | null;
	/** Comentario del director al rechazar (opcional) */
	comentario: string | null;
}

export interface Solicitante {
	uid: string;
	email: string | null;
	nombre: string;
}

// ─── Lectura ──────────────────────────────────────────────────────────────────

const aDate = (v: unknown) => (v instanceof Timestamp ? v.toDate() : null);

export const aSolicitud = (id: string, d: DocumentData): Solicitud => ({
	id,
	fecha: String(d.fecha ?? ""),
	clave: String(d.clave ?? ""),
	datos: d.datos as DatosSolicitud,
	motivo: String(d.motivo ?? ""),
	estado: (["Pendiente", "Aprobada", "Rechazada", "Cancelada"].includes(d.estado)
		? d.estado
		: "Pendiente") as EstadoSolicitud,
	solicitadaPor: {
		uid: String(d.solicitadaPorUid ?? ""),
		email: typeof d.solicitadaPorEmail === "string" ? d.solicitadaPorEmail : null,
		nombre: String(d.solicitadaPorNombre ?? ""),
	},
	creadaEn: aDate(d.creadaEn),
	resueltaPor: d.resueltaPorUid
		? { uid: String(d.resueltaPorUid), nombre: String(d.resueltaPorNombre ?? "") }
		: null,
	resueltaEn: aDate(d.resueltaEn),
	comentario: typeof d.comentario === "string" && d.comentario ? d.comentario : null,
});

const porFechaDePedido = (a: Solicitud, b: Solicitud) =>
	(b.creadaEn?.getTime() ?? Date.now()) - (a.creadaEn?.getTime() ?? Date.now());

/** Director: los pendientes (los más viejos primero, así se resuelven en orden) */
export function suscribirPendientes(
	cb: (s: Solicitud[]) => void,
	onError?: (e: Error) => void,
): () => void {
	return onSnapshot(
		query(collection(db, COL_SOLICITUDES), where("estado", "==", "Pendiente")),
		(snap) =>
			cb(
				snap.docs
					.map((d) => aSolicitud(d.id, d.data()))
					.sort((a, b) => -porFechaDePedido(a, b)),
			),
		(e) => onError?.(e),
	);
}

/** Director: los últimos pedidos (pendientes y resueltos), los más nuevos primero */
export function suscribirRecientes(
	cb: (s: Solicitud[]) => void,
	onError?: (e: Error) => void,
	cuantos = 150,
): () => void {
	return onSnapshot(
		query(collection(db, COL_SOLICITUDES), orderBy("creadaEn", "desc"), limit(cuantos)),
		(snap) => cb(snap.docs.map((d) => aSolicitud(d.id, d.data()))),
		(e) => onError?.(e),
	);
}

/** Pedidos de un día (los ve todo el panel: así nadie pide dos veces lo mismo) */
export function suscribirDelDia(
	fecha: string,
	cb: (s: Solicitud[]) => void,
	onError?: (e: Error) => void,
): () => void {
	return onSnapshot(
		query(collection(db, COL_SOLICITUDES), where("fecha", "==", fecha)),
		(snap) => cb(snap.docs.map((d) => aSolicitud(d.id, d.data())).sort(porFechaDePedido)),
		(e) => onError?.(e),
	);
}

// ─── Textos (los usan Confirmaciones y el aviso de pedidos pendientes) ───────

export const ETIQUETA_TIPO: Record<TipoSolicitud, string> = {
	crear_jornada: "Cargar jornada",
	editar_jornada: "Corregir jornada",
	anular_jornada: "Anular jornada",
	crear_clase: "Registrar clase",
	editar_clase: "Cambiar una clase",
	anular_clase: "Anular clase",
	anular_clase_en_su_turno: "Anular clase (no la dio)",
};

/** "18:00 – 22:00" o "18:00 – sin salida" */
export const textoHorario = (entrada: string, salida: string | null) =>
	`${entrada} – ${salida ?? "sin salida"}`;

/** Minutos entre dos "HH:MM" del mismo día (null si falta la salida) */
export const minutosDeHorario = (entrada: string, salida: string | null) => {
	if (!salida) return null;
	const [he, me] = entrada.split(":").map(Number);
	const [hs, ms] = salida.split(":").map(Number);
	return hs * 60 + ms - (he * 60 + me);
};

/** Una línea que resume el pedido: "Jornada de Ana Gómez: 18:00 – 22:00" */
export function resumenSolicitud(d: DatosSolicitud): string {
	switch (d.tipo) {
		case "crear_jornada":
			return `Jornada de ${d.personaNombre}: ${textoHorario(d.entrada, d.salida)}`;
		case "editar_jornada":
			return `Jornada de ${d.personaNombre}: ${textoHorario(d.antes.entrada, d.antes.salida)} → ${textoHorario(d.despues.entrada, d.despues.salida)}`;
		case "anular_jornada":
			return `Anular la jornada de ${d.personaNombre} (${textoHorario(d.antes.entrada, d.antes.salida)})`;
		case "crear_clase":
			return `${d.cursoNombre} ${d.horaInicio}–${d.horaFin}: la dio ${d.profesoraNombre}${d.esReemplazo ? " (reemplazo)" : ""}`;
		case "editar_clase":
			return `${d.cursoNombre} ${d.horaInicio}–${d.horaFin}: ${d.antes.profesoraNombre} → ${d.despues.profesoraNombre}`;
		case "anular_clase":
			return `Anular ${d.cursoNombre} ${d.horaInicio}–${d.horaFin} (la dio ${d.profesoraNombre})`;
		case "anular_clase_en_su_turno":
			return `Anular ${d.cursoNombre} ${d.horaInicio}–${d.horaFin}: ${d.profesoraNombre} no la dio`;
	}
}

// ─── Crear, cancelar y rechazar ───────────────────────────────────────────────

const claveDe = (fecha: string, d: DatosSolicitud) => {
	switch (d.tipo) {
		case "crear_jornada":
			return `jornada-nueva_${d.personaId}_${fecha}_${d.entrada.replace(":", "")}`;
		case "editar_jornada":
		case "anular_jornada":
			return `jornada_${d.jornadaId}`;
		case "crear_clase":
		case "anular_clase_en_su_turno":
			return `clase_${idClaseDictada(d.cursoId, fecha, d.horaInicio)}`;
		case "editar_clase":
		case "anular_clase":
			return `clase_${d.claseId}`;
	}
};

async function crearSolicitud(
	solicitante: Solicitante,
	fecha: string,
	datos: DatosSolicitud,
	motivo: string,
): Promise<void> {
	const clave = claveDe(fecha, datos);
	const mismas = await getDocs(query(collection(db, COL_SOLICITUDES), where("clave", "==", clave)));
	if (mismas.docs.some((d) => d.data().estado === "Pendiente"))
		throw new Error(
			"Ya hay un pedido pendiente para este mismo registro. Esperá a que el director lo resuelva, o cancelalo para pedir otro.",
		);
	await setDoc(doc(collection(db, COL_SOLICITUDES)), {
		fecha,
		clave,
		tipo: datos.tipo,
		datos,
		motivo,
		estado: "Pendiente",
		solicitadaPorUid: solicitante.uid,
		solicitadaPorEmail: solicitante.email,
		solicitadaPorNombre: solicitante.nombre,
		creadaEn: serverTimestamp(),
		resueltaPorUid: null,
		resueltaPorNombre: null,
		resueltaEn: null,
		comentario: null,
	});
}

/** La secretaria cancela un pedido suyo que todavía no se resolvió */
export async function cancelarSolicitud(s: Solicitud, quien: Solicitante): Promise<void> {
	if (s.estado !== "Pendiente") throw new Error("Este pedido ya se resolvió.");
	await updateDoc(doc(db, COL_SOLICITUDES, s.id), {
		estado: "Cancelada",
		resueltaPorUid: quien.uid,
		resueltaPorNombre: quien.nombre,
		resueltaEn: serverTimestamp(),
	});
}

/** Director: rechaza un pedido (no se aplica nada) */
export async function rechazarSolicitud(
	s: Solicitud,
	director: Solicitante,
	comentario: string,
): Promise<void> {
	const ref = doc(db, COL_SOLICITUDES, s.id);
	const actual = await getDoc(ref);
	if (actual.data()?.estado !== "Pendiente") throw new Error("Este pedido ya se resolvió.");
	await updateDoc(ref, {
		estado: "Rechazada",
		resueltaPorUid: director.uid,
		resueltaPorNombre: director.nombre,
		resueltaEn: serverTimestamp(),
		comentario: comentario.trim() || null,
	});
}

// ─── Aprobar ──────────────────────────────────────────────────────────────────

/** El registro cambió desde que se pidió: no se aplica y se avisa */
export class ErrorConflicto extends Error {}

/**
 * Director: aplica el pedido con las funciones de siempre del repositorio y lo marca
 * aprobado en el mismo lote. Si el registro cambió desde que se pidió, tira ErrorConflicto.
 */
export async function aprobarSolicitud(
	s: Solicitud,
	director: Solicitante,
	contexto: { repo: RepositorioCarga; personal: Persona[]; cursos: Curso[] },
): Promise<void> {
	const ref = doc(db, COL_SOLICITUDES, s.id);
	const actual = await getDoc(ref);
	if (actual.data()?.estado !== "Pendiente") throw new Error("Este pedido ya se resolvió.");

	const { repo, personal, cursos } = contexto;
	const d = s.datos;
	const motivo = `Pedido por ${s.solicitadaPor.nombre || s.solicitadaPor.email || "una secretaria"}: ${s.motivo}`;
	const marcar = (batch: WriteBatch) =>
		batch.update(ref, {
			estado: "Aprobada",
			resueltaPorUid: director.uid,
			resueltaPorNombre: director.nombre,
			resueltaEn: serverTimestamp(),
		});

	// Persona por id; si ya no está en la lista, alcanza con id y nombre guardados
	const persona = (id: string, nombre: string): Persona =>
		personal.find((p) => p.id === id) ?? {
			id,
			nombre,
			apellido: "",
			email: "",
			dni: null,
			rol: "profesora",
			activo: true,
			llaveroUid: null,
			jornadaAbiertaId: null,
			precioHora: null,
		};
	const curso = (id: string) => {
		const c = cursos.find((x) => x.id === id);
		if (!c) throw new Error("El curso de este pedido ya no existe.");
		return c;
	};
	const jornadaActual = async (id: string, antes: { entrada: string; salida: string | null }) => {
		const snap = await getDoc(doc(db, COL.jornadas, id));
		if (!snap.exists()) throw new ErrorConflicto("La jornada ya no existe.");
		const j = aJornada(snap.id, snap.data());
		const salida = j.salida ? horaAR(j.salida) : null;
		if (j.estado !== "Activa" || horaAR(j.entrada) !== antes.entrada || salida !== antes.salida)
			throw new ErrorConflicto(
				`La jornada cambió desde que se pidió: hoy está ${j.estado === "Activa" ? textoHorario(horaAR(j.entrada), salida) : "anulada"}.`,
			);
		return j;
	};
	const claseActual = async (id: string, antes: { profesoraId: string; contarIgual?: boolean }) => {
		const snap = await getDoc(doc(db, COL.clasesDictadas, id));
		if (!snap.exists()) throw new ErrorConflicto("La clase ya no tiene registro.");
		const c = aClase(snap.id, snap.data());
		if (
			c.estado !== "Activa" ||
			c.profesoraDictoId !== antes.profesoraId ||
			(antes.contarIgual !== undefined && c.contarIgual !== antes.contarIgual)
		)
			throw new ErrorConflicto(
				`La clase cambió desde que se pidió: hoy está ${c.estado === "Activa" ? `dada por ${c.profesoraDictoNombre}` : "anulada"}.`,
			);
		return c;
	};

	switch (d.tipo) {
		case "crear_jornada":
			return repo.crearJornadaManual(
				{
					persona: persona(d.personaId, d.personaNombre),
					fecha: s.fecha,
					entrada: d.entrada,
					salida: d.salida,
					motivo,
				},
				marcar,
			);
		case "editar_jornada":
			return repo.editarJornada(await jornadaActual(d.jornadaId, d.antes), d.despues, motivo, marcar);
		case "anular_jornada":
			return repo.anularJornada(await jornadaActual(d.jornadaId, d.antes), motivo, marcar);
		case "crear_clase":
			return repo.crearClaseManual(
				{
					curso: curso(d.cursoId),
					fecha: s.fecha,
					horaInicio: d.horaInicio,
					horaFin: d.horaFin,
					profesora: persona(d.profesoraId, d.profesoraNombre),
					motivo,
				},
				marcar,
			);
		case "editar_clase": {
			const c = await claseActual(d.claseId, d.antes);
			const cur = cursos.find((x) => x.id === c.cursoId);
			return repo.editarClase(
				c,
				{
					profesora: persona(d.despues.profesoraId, d.despues.profesoraNombre),
					contarIgual: d.despues.contarIgual,
					titularIds: cur ? titularesDelDia(cur, diaSemanaDeFecha(c.fecha)) : undefined,
				},
				motivo,
				marcar,
			);
		}
		case "anular_clase":
			return repo.anularClase(await claseActual(d.claseId, { profesoraId: d.profesoraId }), motivo, marcar);
		case "anular_clase_en_su_turno":
			return repo.anularClaseEnSuTurno(
				{
					curso: curso(d.cursoId),
					fecha: s.fecha,
					horaInicio: d.horaInicio,
					horaFin: d.horaFin,
					profesora: persona(d.profesoraId, d.profesoraNombre),
					motivo,
				},
				marcar,
			);
	}
}

// ─── Repositorio de las secretarias: en vez de escribir, pide ────────────────

/**
 * El repositorio de siempre, pero las cargas manuales de jornadas y clases se mandan
 * como pedido. Valida lo mismo que la carga directa, así el error sale al pedir.
 */
export function repositorioConConfirmacion(
	base: RepositorioCarga,
	solicitante: Solicitante,
	/** Nombre de una persona por id (para los textos del pedido) */
	nombreDe: (id: string) => string,
): RepositorioCarga {
	const titulares = (c: Curso, fecha: string) => {
		const ids = titularesDelDia(c, diaSemanaDeFecha(fecha));
		return { ids, nombres: ids.map((id) => c.profesoraNombres[c.profesoraIds.indexOf(id)] ?? "") };
	};
	const claseRegistrada = async (id: string) => {
		const snap = await getDoc(doc(db, COL.clasesDictadas, id));
		return snap.exists() && snap.data().estado !== "Anulada";
	};

	return {
		...base,
		conConfirmacion: true,

		async crearJornadaManual({ persona, fecha, entrada, salida, motivo }) {
			if (fechaHoraAR(fecha, salida) <= fechaHoraAR(fecha, entrada))
				throw new Error("La salida tiene que ser posterior a la entrada.");
			await crearSolicitud(
				solicitante,
				fecha,
				{ tipo: "crear_jornada", personaId: persona.id, personaNombre: nombreCompleto(persona), entrada, salida },
				motivo,
			);
		},

		async editarJornada(jornada, { entrada, salida }, motivo) {
			const e = fechaHoraAR(jornada.fecha, entrada);
			if (salida && fechaHoraAR(jornada.fecha, salida) <= e)
				throw new Error("La salida tiene que ser posterior a la entrada.");
			const antes = {
				entrada: horaAR(jornada.entrada),
				salida: jornada.salida ? horaAR(jornada.salida) : null,
			};
			if (antes.entrada === entrada && antes.salida === salida)
				throw new Error("No hay cambios para guardar.");
			await crearSolicitud(
				solicitante,
				jornada.fecha,
				{
					tipo: "editar_jornada",
					jornadaId: jornada.id,
					personaId: jornada.personalId,
					personaNombre: jornada.personalNombre,
					antes,
					despues: { entrada, salida },
				},
				motivo,
			);
		},

		async anularJornada(jornada, motivo) {
			await crearSolicitud(
				solicitante,
				jornada.fecha,
				{
					tipo: "anular_jornada",
					jornadaId: jornada.id,
					personaId: jornada.personalId,
					personaNombre: jornada.personalNombre,
					antes: {
						entrada: horaAR(jornada.entrada),
						salida: jornada.salida ? horaAR(jornada.salida) : null,
					},
				},
				motivo,
			);
		},

		async crearClaseManual({ curso, fecha, horaInicio, horaFin, profesora, motivo }) {
			if (horaFin <= horaInicio)
				throw new Error("La hora de fin tiene que ser posterior al inicio.");
			if (await claseRegistrada(idClaseDictada(curso.id, fecha, horaInicio)))
				throw new Error("Ya hay una clase registrada en ese horario. Editala desde la lista.");
			const t = titulares(curso, fecha);
			await crearSolicitud(
				solicitante,
				fecha,
				{
					tipo: "crear_clase",
					cursoId: curso.id,
					cursoNombre: curso.nombre,
					horaInicio,
					horaFin,
					profesoraId: profesora.id,
					profesoraNombre: nombreCompleto(profesora),
					titularNombres: t.nombres,
					esReemplazo: !t.ids.includes(profesora.id),
				},
				motivo,
			);
		},

		async editarClase(clase, { profesora, contarIgual, titularIds }, motivo) {
			if (profesora.id === clase.profesoraDictoId && contarIgual === clase.contarIgual)
				throw new Error("No hay cambios para guardar.");
			const ids = titularIds ?? clase.titularIds;
			await crearSolicitud(
				solicitante,
				clase.fecha,
				{
					tipo: "editar_clase",
					claseId: clase.id,
					cursoId: clase.cursoId,
					cursoNombre: clase.cursoNombre,
					horaInicio: clase.horaInicio,
					horaFin: clase.horaFin,
					titularNombres: ids.map(nombreDe),
					antes: {
						profesoraId: clase.profesoraDictoId,
						profesoraNombre: clase.profesoraDictoNombre,
						contarIgual: clase.contarIgual,
					},
					despues: {
						profesoraId: profesora.id,
						profesoraNombre: nombreCompleto(profesora),
						contarIgual,
					},
					esReemplazo: !ids.includes(profesora.id),
				},
				motivo,
			);
		},

		async anularClase(clase, motivo) {
			await crearSolicitud(
				solicitante,
				clase.fecha,
				{
					tipo: "anular_clase",
					claseId: clase.id,
					cursoId: clase.cursoId,
					cursoNombre: clase.cursoNombre,
					horaInicio: clase.horaInicio,
					horaFin: clase.horaFin,
					profesoraId: clase.profesoraDictoId,
					profesoraNombre: clase.profesoraDictoNombre,
				},
				motivo,
			);
		},

		async anularClaseEnSuTurno({ curso, fecha, horaInicio, horaFin, profesora, motivo }) {
			if (await claseRegistrada(idClaseDictada(curso.id, fecha, horaInicio)))
				throw new Error("Esta clase ya tiene un registro guardado. Editala desde el calendario.");
			await crearSolicitud(
				solicitante,
				fecha,
				{
					tipo: "anular_clase_en_su_turno",
					cursoId: curso.id,
					cursoNombre: curso.nombre,
					horaInicio,
					horaFin,
					profesoraId: profesora.id,
					profesoraNombre: nombreCompleto(profesora),
				},
				motivo,
			);
		},
	};
}

/** "4 h 30 min" para mostrar cuánto suma una jornada pedida */
export const duracionPedida = (entrada: string, salida: string | null) => {
	const m = minutosDeHorario(entrada, salida);
	if (m === null || m <= 0) return null;
	return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
};

/** Usuario logueado (para firmar pedidos y resoluciones) */
export const usuarioActual = (nombre: string | null | undefined): Solicitante => ({
	uid: auth.currentUser?.uid ?? "",
	email: auth.currentUser?.email ?? null,
	nombre: nombre?.trim() || auth.currentUser?.email || "",
});
