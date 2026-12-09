"use client";

/**
 * Ciclo lectivo del espacio del panel en que se está (sale de la URL, ver lib/ciclos.ts).
 */
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { cicloDeRuta, rutaEnCiclo, type Ciclo } from "@/lib/ciclos";
import { leerCicloPorCurso } from "@/lib/services/ciclosServices";

export function useCiclo(): Ciclo {
	return cicloDeRuta(usePathname() ?? "/admin");
}

/** Arma rutas del panel dentro del espacio del ciclo actual: ruta("/admin/cursos") */
export function useRutaCiclo(): (ruta: string) => string {
	const ciclo = useCiclo();
	return useCallback((ruta: string) => rutaEnCiclo(ruta, ciclo), [ciclo]);
}

/** id → ciclo de todos los cursos; null mientras carga */
export function useCicloPorCurso(): Map<string, number> | null {
	const [mapa, setMapa] = useState<Map<string, number> | null>(null);
	useEffect(() => {
		let vigente = true;
		leerCicloPorCurso()
			.then((m) => vigente && setMapa(m))
			.catch(() => vigente && setMapa(new Map()));
		return () => {
			vigente = false;
		};
	}, []);
	return mapa;
}
