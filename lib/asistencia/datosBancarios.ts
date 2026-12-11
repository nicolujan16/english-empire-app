/**
 * Alias y CBU/CVU para pagarle a cada persona. Funciones puras.
 * Se guardan en `PersonalLiquidacion/{personalId}` (solo director), junto al precio
 * por hora; los de los recibos manuales, en el mismo recibo.
 */
import type { DatosBancarios } from "./tipos";

export const SIN_DATOS_BANCARIOS: DatosBancarios = { alias: null, cbu: null };

/** Lo que está guardado en un doc (campos `alias` y `cbu`), con lo vacío en null */
export const leerDatosBancarios = (d: {
	alias?: unknown;
	cbu?: unknown;
} | null | undefined): DatosBancarios => ({
	alias: typeof d?.alias === "string" && d.alias.trim() ? d.alias.trim() : null,
	cbu: typeof d?.cbu === "string" && d.cbu.trim() ? d.cbu.trim() : null,
});

/** El alias tal como lo usan los bancos: sin espacios y en minúsculas */
export const normalizarAlias = (texto: string) => texto.trim().toLowerCase();

/** El CBU/CVU solo con sus dígitos (se puede pegar con espacios o guiones) */
export const normalizarCbu = (texto: string) => texto.replace(/[\s-]/g, "");

/**
 * Por qué no sirve lo escrito, o null si está bien. Vacío está bien (se borra).
 * Alias: de 6 a 20 caracteres, letras, números, puntos y guiones.
 * CBU y CVU: 22 dígitos.
 */
export const problemaAlias = (texto: string): string | null => {
	const alias = normalizarAlias(texto);
	if (!alias) return null;
	return /^[a-z0-9.-]{6,20}$/.test(alias)
		? null
		: "El alias tiene de 6 a 20 caracteres: letras, números, puntos y guiones.";
};

export const problemaCbu = (texto: string): string | null => {
	const cbu = normalizarCbu(texto);
	if (!cbu) return null;
	return /^\d{22}$/.test(cbu) ? null : "El CBU o CVU tiene 22 números.";
};

/** Lo escrito en el formulario, listo para guardar */
export const datosBancariosDesde = (alias: string, cbu: string): DatosBancarios => ({
	alias: normalizarAlias(alias) || null,
	cbu: normalizarCbu(cbu) || null,
});

export const mismosDatosBancarios = (a: DatosBancarios, b: DatosBancarios) =>
	a.alias === b.alias && a.cbu === b.cbu;
