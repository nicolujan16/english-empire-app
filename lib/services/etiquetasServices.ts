/**
 * Importar etiquetas de un ciclo a otro ("Copiar etiquetas desde 2026", en Etiquetas 2027).
 *
 * Cada etiqueta importada es un doc nuevo del ciclo destino (id `nombre-2027`) con los
 * mismos datos y `importadaDe` = id de la original. La original no se toca.
 * Con `copiarAlumnos`, los alumnos (Users e Hijos) que tienen la original también reciben
 * la nueva: se suma a su array `etiquetas`, sin sacar nada.
 */
import {
	arrayUnion,
	collection,
	doc,
	getDoc,
	getDocs,
	query,
	serverTimestamp,
	setDoc,
	where,
	writeBatch,
	type DocumentReference,
} from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import { idEtiquetaNueva } from "@/lib/etiquetas";

/** Escrituras por lote (el máximo de Firestore es 500) */
const POR_LOTE = 450;

export interface EtiquetaParaImportar {
	id: string;
	nombre: string;
	descripcion?: string | null;
	color: string;
	descuentoInscripcion: number | null;
	descuentoCuota: number | null;
	acumulableConGrupoFamiliar: boolean;
	activa: boolean;
}

export interface ResultadoImportacion {
	importadas: number;
	/** Nombres de las que ya existían en el ciclo destino (no se pisan) */
	yaExistian: string[];
	/** Alumnos (titulares e hijos) a los que se les asignó alguna etiqueta */
	alumnos: number;
}

/** Alumnos que tienen la etiqueta: refs de Users e Hijos */
async function alumnosConEtiqueta(etiquetaId: string): Promise<DocumentReference[]> {
	const [users, hijos] = await Promise.all(
		["Users", "Hijos"].map((col) =>
			getDocs(
				query(collection(db, col), where("etiquetas", "array-contains", etiquetaId)),
			),
		),
	);
	return [...users.docs, ...hijos.docs].map((d) => d.ref);
}

export async function importarEtiquetas(
	etiquetas: EtiquetaParaImportar[],
	cicloDestino: number,
	copiarAlumnos: boolean,
	onProgreso?: (hechas: number, total: number) => void,
): Promise<ResultadoImportacion> {
	const resultado: ResultadoImportacion = { importadas: 0, yaExistian: [], alumnos: 0 };
	const alumnosTocados = new Set<string>();

	onProgreso?.(0, etiquetas.length);
	for (const [i, origen] of etiquetas.entries()) {
		const ref = doc(db, "EtiquetasDescuento", idEtiquetaNueva(origen.nombre, cicloDestino));
		if ((await getDoc(ref)).exists()) {
			resultado.yaExistian.push(origen.nombre);
			onProgreso?.(i + 1, etiquetas.length);
			continue;
		}

		await setDoc(ref, {
			nombre: origen.nombre,
			descripcion: origen.descripcion ?? null,
			color: origen.color,
			descuentoInscripcion: origen.descuentoInscripcion,
			descuentoCuota: origen.descuentoCuota,
			acumulableConGrupoFamiliar: origen.acumulableConGrupoFamiliar,
			activa: origen.activa,
			ciclo: cicloDestino,
			importadaDe: origen.id,
			creadoEn: serverTimestamp(),
			actualizadoEn: serverTimestamp(),
		});
		resultado.importadas++;

		if (copiarAlumnos) {
			const refs = await alumnosConEtiqueta(origen.id);
			for (let j = 0; j < refs.length; j += POR_LOTE) {
				const batch = writeBatch(db);
				refs
					.slice(j, j + POR_LOTE)
					.forEach((r) => batch.update(r, { etiquetas: arrayUnion(ref.id) }));
				await batch.commit();
			}
			refs.forEach((r) => alumnosTocados.add(r.path));
		}
		onProgreso?.(i + 1, etiquetas.length);
	}

	resultado.alumnos = alumnosTocados.size;
	return resultado;
}
