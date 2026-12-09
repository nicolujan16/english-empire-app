/**
 * Actualización inicial de los ciclos lectivos (se aplica desde /2027, solo el director).
 *
 * Agrega `ciclo: 2026` a los cursos y las inscripciones que todavía no tienen el campo,
 * y crea los docs de `Ciclos`:
 *   - Ciclos/2026 → { anio, estado: "activo", inscripcionesWeb: true, marcado: {...} }
 *   - Ciclos/2027 → { anio, estado: "preparacion", inscripcionesWeb: false }
 *
 * No toca ningún otro campo ni borra nada. Se puede aplicar de nuevo sin problema: los
 * docs que ya tienen `ciclo` no se tocan, y los de `Ciclos` que ya existen conservan su
 * estado (solo se suman los contadores de `marcado`).
 */
import {
	collection,
	doc,
	getDoc,
	getDocs,
	increment,
	serverTimestamp,
	Timestamp,
	writeBatch,
	type QuerySnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import { CICLO_INICIAL, cicloDelDoc, inscripcionWebAbierta } from "@/lib/ciclos";

const CICLO_NUEVO = 2027;

/** Escrituras por lote (el máximo de Firestore es 500) */
const POR_LOTE = 450;

export interface MarcadoCiclo {
	cursos: number;
	inscripciones: number;
	en: Date | null;
	porNombre: string;
}

export interface EstadoMarcado {
	cursosSinCiclo: number;
	inscripcionesSinCiclo: number;
	/** Ciclos/2026.marcado: null si la actualización nunca se aplicó */
	marcado: MarcadoCiclo | null;
	/** true si falta aplicar la actualización (o se cargó algo sin ciclo después) */
	pendiente: boolean;
}

const sinCiclo = (snap: QuerySnapshot) =>
	snap.docs.filter((d) => d.data().ciclo === undefined || d.data().ciclo === null);

const leerMarcado = (d: Record<string, unknown> | undefined): MarcadoCiclo | null => {
	const m = d?.marcado as Record<string, unknown> | undefined;
	if (!m) return null;
	return {
		cursos: typeof m.cursos === "number" ? m.cursos : 0,
		inscripciones: typeof m.inscripciones === "number" ? m.inscripciones : 0,
		en: m.ultimaVez instanceof Timestamp ? m.ultimaVez.toDate() : null,
		porNombre: typeof m.porNombre === "string" ? m.porNombre : "",
	};
};

/**
 * Lee id → ciclo de todos los cursos. Los arrays `cursos` de Users e Hijos (y
 * `cursosAsignados` de Teachers) mezclan cursos de todos los ciclos: se separan con esto.
 */
export async function leerCicloPorCurso(): Promise<Map<string, number>> {
	const snap = await getDocs(collection(db, "Cursos"));
	return new Map(snap.docs.map((d) => [d.id, cicloDelDoc(d.data())]));
}

export interface InscripcionWeb {
	/** ¿La web inscribe a los cursos de este ciclo? */
	abierta: (ciclo: number) => boolean;
	/** Ciclos con la inscripción web abierta, de menor a mayor */
	abiertos: number[];
}

/**
 * Qué ciclos tienen la inscripción por la web abierta (Ciclos es de lectura pública: lo usa
 * la web). Si no se puede leer, se toma solo el ciclo inicial, como antes de existir Ciclos.
 */
export async function leerInscripcionWeb(): Promise<InscripcionWeb> {
	let docs = new Map<number, Record<string, unknown>>();
	try {
		const snap = await getDocs(collection(db, "Ciclos"));
		docs = new Map(snap.docs.map((d) => [Number(d.id), d.data()]));
	} catch (error) {
		console.error("No se pudo leer Ciclos:", error);
	}
	const abierta = (ciclo: number) => inscripcionWebAbierta(docs.get(ciclo), ciclo);
	const abiertos = [...new Set([CICLO_INICIAL, ...docs.keys()])]
		.filter(abierta)
		.sort((a, b) => a - b);
	return { abierta, abiertos };
}

/** ¿Ya se aplicó la actualización? (una sola lectura: la usa el layout de /2027 en cada entrada) */
export async function actualizacionAplicada(): Promise<boolean> {
	const ciclo = await getDoc(doc(db, "Ciclos", String(CICLO_INICIAL)));
	return leerMarcado(ciclo.data()) !== null;
}

/** Cuántos cursos e inscripciones faltan marcar y si la actualización ya se aplicó */
export async function leerEstadoMarcado(): Promise<EstadoMarcado> {
	const [cursos, inscripciones, ciclo] = await Promise.all([
		getDocs(collection(db, "Cursos")),
		getDocs(collection(db, "Inscripciones")),
		getDoc(doc(db, "Ciclos", String(CICLO_INICIAL))),
	]);
	const cursosSinCiclo = sinCiclo(cursos).length;
	const inscripcionesSinCiclo = sinCiclo(inscripciones).length;
	const marcado = leerMarcado(ciclo.data());
	return {
		cursosSinCiclo,
		inscripcionesSinCiclo,
		marcado,
		pendiente: marcado === null || cursosSinCiclo + inscripcionesSinCiclo > 0,
	};
}

/**
 * Aplica la actualización. `onProgreso` recibe los docs marcados y el total (cursos +
 * inscripciones). Si falla a mitad de camino, los lotes ya escritos quedan: se vuelve a
 * aplicar y sigue con los que faltan.
 */
export async function aplicarMarcadoCiclo(
	por: { uid: string; nombre: string },
	onProgreso?: (hechos: number, total: number) => void,
): Promise<void> {
	const [cursosSnap, inscripcionesSnap, ciclo2026, ciclo2027] = await Promise.all([
		getDocs(collection(db, "Cursos")),
		getDocs(collection(db, "Inscripciones")),
		getDoc(doc(db, "Ciclos", String(CICLO_INICIAL))),
		getDoc(doc(db, "Ciclos", String(CICLO_NUEVO))),
	]);
	const cursos = sinCiclo(cursosSnap);
	const inscripciones = sinCiclo(inscripcionesSnap);
	const pendientes = [...cursos, ...inscripciones];

	let hechos = 0;
	onProgreso?.(hechos, pendientes.length);
	for (let i = 0; i < pendientes.length; i += POR_LOTE) {
		const lote = pendientes.slice(i, i + POR_LOTE);
		const batch = writeBatch(db);
		// Solo el campo nuevo: update no toca el resto del doc
		lote.forEach((d) => batch.update(d.ref, { ciclo: CICLO_INICIAL }));
		await batch.commit();
		hechos += lote.length;
		onProgreso?.(hechos, pendientes.length);
	}

	// Al final, para que el ciclo 2026 figure como actualizado solo si todo lo anterior salió
	const batch = writeBatch(db);
	batch.set(
		doc(db, "Ciclos", String(CICLO_INICIAL)),
		{
			anio: CICLO_INICIAL,
			...(ciclo2026.exists()
				? {}
				: { estado: "activo", inscripcionesWeb: true, creadoEn: serverTimestamp() }),
			marcado: {
				cursos: increment(cursos.length),
				inscripciones: increment(inscripciones.length),
				ultimaVez: serverTimestamp(),
				porUid: por.uid,
				porNombre: por.nombre,
			},
		},
		{ merge: true },
	);
	if (!ciclo2027.exists()) {
		batch.set(doc(db, "Ciclos", String(CICLO_NUEVO)), {
			anio: CICLO_NUEVO,
			estado: "preparacion",
			inscripcionesWeb: false,
			creadoEn: serverTimestamp(),
			creadoPorUid: por.uid,
		});
	}
	await batch.commit();
}
