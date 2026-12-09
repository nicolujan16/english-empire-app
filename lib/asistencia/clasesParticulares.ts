/**
 * Clases particulares (`ClasesParticulares`): las carga el director desde el calendario
 * para una clase fuera de los cursos, con horario, quién la dio y cuánto cobra por ella.
 * Ese monto se suma a su recibo (ver liquidacion.ts). No se borran: se anulan, y todo
 * cambio queda en el historial y en la auditoría, como las jornadas y las clases.
 */
import {
	arrayUnion,
	collection,
	doc,
	serverTimestamp,
	writeBatch,
	type DocumentData,
} from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import { esHoraValida } from "./fechas";
import { COL, auditar, cambio, historialDesde } from "./repositorio";
import { nombreCompleto, type ClaseParticular, type Persona } from "./tipos";

export const aClaseParticular = (id: string, d: DocumentData): ClaseParticular => ({
	id,
	fecha: String(d.fecha ?? ""),
	horaInicio: String(d.horaInicio ?? ""),
	horaFin: String(d.horaFin ?? ""),
	profesoraId: String(d.profesoraId ?? ""),
	profesoraNombre: String(d.profesoraNombre ?? ""),
	monto: typeof d.monto === "number" && Number.isFinite(d.monto) ? d.monto : 0,
	detalle: String(d.detalle ?? ""),
	estado: d.estado === "Anulada" ? "Anulada" : "Activa",
	historial: historialDesde(d.historial),
});

export interface ClaseParticularInput {
	fecha: string;
	horaInicio: string;
	horaFin: string;
	profesora: Persona;
	monto: number;
	detalle: string;
}

function validar(c: ClaseParticularInput) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha)) throw new Error("La fecha no es válida.");
	if (!esHoraValida(c.horaInicio) || !esHoraValida(c.horaFin))
		throw new Error("Revisá el horario.");
	if (c.horaFin <= c.horaInicio)
		throw new Error("La hora de fin tiene que ser posterior al inicio.");
	if (!Number.isFinite(c.monto) || c.monto <= 0)
		throw new Error("El monto tiene que ser mayor que 0.");
}

const montoTexto = (m: number) => `$ ${m}`;

export async function crearClaseParticular(c: ClaseParticularInput): Promise<void> {
	validar(c);
	const ref = doc(collection(db, COL.clasesParticulares));
	const profesoraNombre = nombreCompleto(c.profesora);
	const monto = Math.round(c.monto * 100) / 100;
	const batch = writeBatch(db);
	batch.set(ref, {
		fecha: c.fecha,
		horaInicio: c.horaInicio,
		horaFin: c.horaFin,
		profesoraId: c.profesora.id,
		profesoraNombre,
		monto,
		detalle: c.detalle.trim(),
		estado: "Activa",
		historial: [
			cambio(
				"creacion",
				null,
				`${profesoraNombre} · ${c.horaInicio}–${c.horaFin} · ${montoTexto(monto)}`,
				"Clase particular",
			),
		],
		creadoEn: serverTimestamp(),
		actualizadoEn: serverTimestamp(),
	});
	auditar(batch, {
		accion: "crear_clase_particular",
		coleccion: COL.clasesParticulares,
		docId: ref.id,
		detalle: { profesoraId: c.profesora.id, fecha: c.fecha, horaInicio: c.horaInicio, monto },
	});
	await batch.commit();
}

/** Cambia horario, quién la dio, monto o detalle. El motivo queda en el historial */
export async function editarClaseParticular(
	clase: ClaseParticular,
	c: Omit<ClaseParticularInput, "fecha">,
	motivo: string,
): Promise<void> {
	validar({ ...c, fecha: clase.fecha });
	const monto = Math.round(c.monto * 100) / 100;
	const profesoraNombre = nombreCompleto(c.profesora);
	const detalle = c.detalle.trim();

	const cambios = [];
	const horarioAntes = `${clase.horaInicio}–${clase.horaFin}`;
	const horario = `${c.horaInicio}–${c.horaFin}`;
	if (horarioAntes !== horario) cambios.push(cambio("horario", horarioAntes, horario, motivo));
	if (clase.profesoraId !== c.profesora.id)
		cambios.push(cambio("profesora", clase.profesoraNombre, profesoraNombre, motivo));
	if (clase.monto !== monto)
		cambios.push(cambio("monto", montoTexto(clase.monto), montoTexto(monto), motivo));
	if (clase.detalle !== detalle) cambios.push(cambio("detalle", clase.detalle, detalle, motivo));
	if (cambios.length === 0) throw new Error("No hay cambios para guardar.");

	const batch = writeBatch(db);
	batch.update(doc(db, COL.clasesParticulares, clase.id), {
		horaInicio: c.horaInicio,
		horaFin: c.horaFin,
		profesoraId: c.profesora.id,
		profesoraNombre,
		monto,
		detalle,
		historial: arrayUnion(...cambios),
		actualizadoEn: serverTimestamp(),
	});
	auditar(batch, {
		accion: "editar_clase_particular",
		coleccion: COL.clasesParticulares,
		docId: clase.id,
		motivo,
		detalle: {
			profesoraAntes: clase.profesoraId,
			profesora: c.profesora.id,
			montoAntes: clase.monto,
			monto,
		},
	});
	await batch.commit();
}

/** No se borra: queda Anulada (deja de sumar al recibo) con el motivo en el historial */
export async function anularClaseParticular(
	clase: ClaseParticular,
	motivo: string,
): Promise<void> {
	const batch = writeBatch(db);
	batch.update(doc(db, COL.clasesParticulares, clase.id), {
		estado: "Anulada",
		historial: arrayUnion(cambio("estado", "Activa", "Anulada", motivo)),
		actualizadoEn: serverTimestamp(),
	});
	auditar(batch, {
		accion: "anular_clase_particular",
		coleccion: COL.clasesParticulares,
		docId: clase.id,
		motivo,
		detalle: { profesoraId: clase.profesoraId, fecha: clase.fecha, monto: clase.monto },
	});
	await batch.commit();
}
