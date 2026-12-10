/**
 * Alumnos de cada curso en un mes: los que tienen cuota de ese curso en ese mes,
 * pendiente o pagada (las "Incobrable" no cuentan). Un alumno cuenta una vez por curso
 * aunque tenga más de una cuota del mes, y el que entra a mitad de mes (primera cuota
 * proporcional) cuenta como alumno completo. Los becados tienen cuota de $0: cuentan.
 *
 * Es la cantidad de alumnos del pago de las profesoras (monto fijo × alumnos × %): así
 * los recibos de un mes no cambian con las altas y bajas de los meses siguientes.
 * Antes de liquidar un mes, las cuotas de ese mes tienen que estar en orden (las de
 * los alumnos que se fueron, borradas).
 */
import { collection, onSnapshot, query, where, type DocumentData } from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import type { Curso } from "./tipos";

/** Alumnos por id de curso */
export type AlumnosPorCurso = Map<string, number>;

/** Estados de cuota que cuentan como alumno del curso en el mes */
const ESTADOS_QUE_CUENTAN = new Set(["Pendiente", "Pagado"]);

/** Cuenta los alumnos distintos de cada curso con cuota que cuenta */
export function contarAlumnosPorCurso(cuotas: DocumentData[]): AlumnosPorCurso {
	const porCurso = new Map<string, Set<string>>();
	for (const c of cuotas) {
		if (!ESTADOS_QUE_CUENTAN.has(c.estado)) continue;
		if (typeof c.cursoId !== "string" || typeof c.alumnoId !== "string") continue;
		const alumnos = porCurso.get(c.cursoId) ?? new Set<string>();
		alumnos.add(c.alumnoId);
		porCurso.set(c.cursoId, alumnos);
	}
	return new Map([...porCurso].map(([id, alumnos]) => [id, alumnos.size]));
}

/** Alumnos por curso del mes "YYYY-MM", en vivo (una sola consulta a Cuotas) */
export function suscribirAlumnosDelMes(
	periodo: string,
	cb: (a: AlumnosPorCurso) => void,
	onError?: (e: Error) => void,
): () => void {
	const [anio, mes] = periodo.split("-").map(Number);
	return onSnapshot(
		query(collection(db, "Cuotas"), where("anio", "==", anio), where("mes", "==", mes)),
		(snap) => cb(contarAlumnosPorCurso(snap.docs.map((d) => d.data()))),
		(e) => onError?.(e),
	);
}

/** Los cursos con la cantidad de alumnos de ese mes (sin cuotas = 0 alumnos) */
export const conAlumnosDelMes = (cursos: Curso[], alumnos: AlumnosPorCurso): Curso[] =>
	cursos.map((c) => ({ ...c, cantidadAlumnos: alumnos.get(c.id) ?? 0 }));
