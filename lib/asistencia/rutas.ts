/**
 * Rutas de la sección "Registro de Asistencias" dentro del panel de admin.
 * Están acá para no repetir el prefijo en cada link.
 *
 * `rutasAsistencia` son las del espacio del ciclo por defecto. En los componentes se usa
 * useRutasAsistencia(), que las arma dentro del espacio del ciclo en que se está (/2027/…):
 * la sección es común a los dos ciclos, pero así no saca al usuario del espacio.
 */
import { useMemo } from "react";
import { rutaEnCiclo } from "@/lib/ciclos";
import { useCiclo } from "@/lib/useCiclo";

export const RUTA_ASISTENCIA = "/admin/registro-asistencias";

export const rutasAsistencia = {
	calendario: (periodo?: string) =>
		periodo ? `${RUTA_ASISTENCIA}?periodo=${periodo}` : RUTA_ASISTENCIA,
	recibos: (periodo?: string) =>
		periodo
			? `${RUTA_ASISTENCIA}/recibos?periodo=${periodo}`
			: `${RUTA_ASISTENCIA}/recibos`,
	carga: (tab?: string) =>
		tab ? `${RUTA_ASISTENCIA}/carga?tab=${tab}` : `${RUTA_ASISTENCIA}/carga`,
	lector: () => `${RUTA_ASISTENCIA}/lector`,
	confirmaciones: () => `${RUTA_ASISTENCIA}/confirmaciones`,
};

export type RutasAsistencia = typeof rutasAsistencia;

/** Las rutas de la sección dentro del espacio del ciclo actual */
export function useRutasAsistencia(): RutasAsistencia {
	const ciclo = useCiclo();
	return useMemo(
		() => ({
			calendario: (periodo?: string) => rutaEnCiclo(rutasAsistencia.calendario(periodo), ciclo),
			recibos: (periodo?: string) => rutaEnCiclo(rutasAsistencia.recibos(periodo), ciclo),
			carga: (tab?: string) => rutaEnCiclo(rutasAsistencia.carga(tab), ciclo),
			lector: () => rutaEnCiclo(rutasAsistencia.lector(), ciclo),
			confirmaciones: () => rutaEnCiclo(rutasAsistencia.confirmaciones(), ciclo),
		}),
		[ciclo],
	);
}
