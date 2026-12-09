/**
 * Ciclos lectivos. Funciones puras (las usan la web, el panel y el servidor).
 *
 * Cada ciclo es un "espacio" del panel de admin con su propia ruta. En el subdominio admin:
 *   - 2026 → "/…"      (en el código, "/admin/…")
 *   - 2027 → "/2027/…" (en el código, "/admin/2027/…")
 * Las páginas de /2027 son las mismas que las de 2026 (app/admin/2027 solo las re-exporta):
 * cada una lee el ciclo de la URL con useCiclo() (lib/useCiclo.ts) y filtra o guarda con él.
 * Cuando el trabajo diario pase a 2027 se invierte (2027 en "/" y 2026 en "/2026"): se cambia
 * CICLO_POR_DEFECTO y se re-exportan las páginas bajo app/admin/2026.
 *
 * Los cursos y las inscripciones guardan a qué ciclo pertenecen en el campo `ciclo` (número).
 * Los que se cargaron antes de que existiera ese campo son del CICLO_INICIAL.
 * Las cuotas no lo necesitan: un curso cobra solo meses de su ciclo, así que `anio` = ciclo.
 */

/** Ciclo de los cursos e inscripciones cargados antes de que existiera el campo `ciclo` */
export const CICLO_INICIAL = 2026;

/** Ciclo que se abre en la ruta "/" del panel */
export const CICLO_POR_DEFECTO = 2026;

/** Ciclos que tienen espacio en el panel, en el orden del selector */
export const CICLOS = [2026, 2027] as const;

export type Ciclo = (typeof CICLOS)[number];

/** Ruta del panel siempre con el prefijo "/admin" (en el subdominio admin llega sin él) */
export const normalizarRutaAdmin = (pathname: string) =>
	pathname === "/admin" || pathname.startsWith("/admin/") ? pathname : `/admin${pathname === "/" ? "" : pathname}`;

/**
 * Ciclo del espacio al que pertenece una ruta del panel: "/admin/2027/…" (o "/2027/…" en el
 * subdominio admin) es 2027; cualquier otra ruta es la del ciclo por defecto.
 */
export function cicloDeRuta(pathname: string): Ciclo {
	const m = /^\/admin\/(\d{4})(?:[/?]|$)/.exec(normalizarRutaAdmin(pathname));
	const anio = m ? Number(m[1]) : null;
	return CICLOS.find((c) => c === anio) ?? CICLO_POR_DEFECTO;
}

/** Ruta sin el prefijo del ciclo: "/admin/2027/cursos" → "/admin/cursos" */
export function rutaSinCiclo(pathname: string): string {
	const ruta = normalizarRutaAdmin(pathname);
	const ciclo = cicloDeRuta(ruta);
	if (ciclo === CICLO_POR_DEFECTO) return ruta;
	const resto = ruta.slice(`/admin/${ciclo}`.length);
	return `/admin${resto}`;
}

/**
 * La misma ruta del panel dentro del espacio de un ciclo:
 * ("/admin/cursos", 2027) → "/admin/2027/cursos"; ("/admin", 2027) → "/admin/2027".
 * Las rutas que no son del panel ("/admin-login", la web) quedan igual.
 */
export function rutaEnCiclo(ruta: string, ciclo: Ciclo): string {
	if (ruta !== "/admin" && !ruta.startsWith("/admin/") && !ruta.startsWith("/admin?")) return ruta;
	const base = rutaSinCiclo(ruta);
	if (ciclo === CICLO_POR_DEFECTO) return base;
	return `/admin/${ciclo}${base.slice("/admin".length)}`;
}

/** Ciclo guardado en un doc de Cursos o Inscripciones (los viejos no lo tienen: CICLO_INICIAL) */
export const cicloDelDoc = (d: { ciclo?: unknown } | undefined | null): number =>
	typeof d?.ciclo === "number" ? d.ciclo : CICLO_INICIAL;

/**
 * Id del doc de un curso nuevo: el nombre sin acentos ni símbolos ("Kinder A" → "KinderA").
 * Los de otros ciclos llevan el año ("KinderA_2027"), así no pisan al del ciclo inicial.
 */
export function idCursoNuevo(nombre: string, ciclo: number): string {
	const base = nombre
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-zA-Z0-9]/g, "");
	return ciclo === CICLO_INICIAL ? base : `${base}_${ciclo}`;
}

/** "Kinder A" + 2027 → "Kinder A · 2027", para listas que mezclan cursos de varios ciclos */
export const nombreConCiclo = (nombre: string, ciclo: number) => `${nombre} · ${ciclo}`;

/**
 * Ids de los cursos de una lista que pertenecen a un ciclo.
 * `cicloPorCurso`: id → ciclo de cada curso (cursos borrados: no están y no cuentan).
 */
export const cursosDelCiclo = (
	cursoIds: readonly string[] | undefined | null,
	cicloPorCurso: ReadonlyMap<string, number>,
	ciclo: number,
): string[] => (cursoIds ?? []).filter((id) => cicloPorCurso.get(id) === ciclo);

/** ¿La inscripción por la web está abierta para el ciclo? (doc de Ciclos/{ciclo}) */
export const inscripcionWebAbierta = (
	cicloDoc: { inscripcionesWeb?: unknown } | undefined | null,
	ciclo: number,
): boolean =>
	typeof cicloDoc?.inscripcionesWeb === "boolean"
		? cicloDoc.inscripcionesWeb
		: ciclo === CICLO_INICIAL; // sin doc (antes de la actualización): solo el ciclo inicial
