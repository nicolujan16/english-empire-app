/**
 * Etiquetas de descuento por ciclo lectivo.
 *
 * Cada etiqueta (`EtiquetasDescuento`) es de un ciclo: campo `ciclo`; las que no lo tienen
 * son del ciclo inicial (2026), como los cursos. Los alumnos guardan en `etiquetas` los ids
 * de sus etiquetas de todos los ciclos, y el descuento de un curso sale solo de las
 * etiquetas del ciclo de ese curso: "Hermanos" 2026 no descuenta en un curso 2027.
 *
 * Funciones puras: se usan en el panel, en la web y en la API (la cloud function de
 * cuotas tiene su propia copia de la regla: es otro paquete).
 */
import { CICLO_INICIAL, cicloDelDoc } from "@/lib/ciclos";

/** "Convenio Club Atlético" → "convenio-club-atletico" */
export const slugEtiqueta = (texto: string): string =>
	texto
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "") // elimina tildes
		.replace(/[^a-z0-9\s-]/g, "") // solo letras, números, espacios y guiones
		.trim()
		.replace(/\s+/g, "-"); // espacios → guiones

/**
 * Id del doc de una etiqueta nueva: el nombre en slug. Las de otros ciclos llevan el año
 * ("hermanos-2027"), así no pisan a la del ciclo inicial.
 */
export const idEtiquetaNueva = (nombre: string, ciclo: number): string => {
	const base = slugEtiqueta(nombre.trim());
	return ciclo === CICLO_INICIAL ? base : `${base}-${ciclo}`;
};

/** ¿La etiqueta (datos del doc) es del ciclo? */
export const esEtiquetaDelCiclo = (
	d: { ciclo?: unknown } | undefined | null,
	ciclo: number,
): boolean => cicloDelDoc(d) === ciclo;
