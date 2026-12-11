/**
 * Planilla de pagos del mes: una fila por recibo (personal y recibos manuales) con
 * los datos para pagarle y el total a cobrar. Funciones puras.
 * El total es el mismo que suma "Total a pagar" en Recibos: si el recibo se editó a
 * mano, lo editado; si no, lo calculado hoy.
 */
import { SIN_DATOS_BANCARIOS } from "./datosBancarios";
import { redondearCentavos } from "./dinero";
import type { EstadoRecibo, Liquidacion } from "./liquidacion";
import { nombreParaRecibo } from "./reciboImpreso";
import {
	totalDelRecibo,
	type DatosBancarios,
	type Persona,
	type Recibo,
	type ReciboManual,
} from "./tipos";

export type GrupoPlanilla = "secretaria" | "profesora" | "otros";

export interface FilaPlanilla {
	/** personalId, o el id del recibo manual */
	id: string;
	grupo: GrupoPlanilla;
	numeroTexto: string | null;
	/** "Apellido, Nombre", como va en el recibo */
	nombre: string;
	dni: string | null;
	/** "Secretaria", "Profesora", "Secretaria y profesora" o la categoría del manual */
	detalleRol: string;
	datosBancarios: DatosBancarios;
	total: number;
	estado: EstadoRecibo;
}

export interface SeccionPlanilla {
	grupo: GrupoPlanilla;
	titulo: string;
	filas: FilaPlanilla[];
	subtotal: number;
}

const TITULOS: Record<GrupoPlanilla, string> = {
	secretaria: "Secretarias",
	profesora: "Profesoras",
	otros: "Otros",
};

/** Lo que se le paga: lo editado a mano si hay, si no lo calculado hoy */
export const totalAPagar = (l: Liquidacion, recibo?: Recibo) =>
	recibo?.edicion ? totalDelRecibo(recibo) : l.totalAPagar;

/**
 * Recibo en $0: la persona no tuvo nada que cobrar en el mes (por ejemplo, una
 * secretaria que no vino). Se oculta salvo que Juan pida verlos. No cuenta como en
 * cero si falta un precio (el $0 es un error a corregir) ni si ya tiene un recibo
 * generado por otro monto (el registro cambió después: hay que revisarlo).
 */
export const reciboEnCero = (l: Liquidacion, recibo?: Recibo) =>
	totalAPagar(l, recibo) === 0 &&
	!l.faltaPrecio &&
	(!recibo || totalDelRecibo(recibo) === 0);

export const reciboManualEnCero = (r: ReciboManual) => r.total === 0;

const porNombre = (a: FilaPlanilla, b: FilaPlanilla) =>
	a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });

export function armarPlanilla({
	liquidaciones,
	recibos,
	estados,
	manuales,
	personal,
}: {
	liquidaciones: Liquidacion[];
	recibos: Map<string, Recibo>;
	estados: Map<string, EstadoRecibo>;
	manuales: ReciboManual[];
	personal: Persona[];
}): { secciones: SeccionPlanilla[]; total: number; cantidad: number } {
	const personas = new Map(personal.map((p) => [p.id, p]));

	const filasPersonal = liquidaciones.map((l): FilaPlanilla => {
		const recibo = recibos.get(l.personalId);
		const persona = personas.get(l.personalId);
		return {
			id: l.personalId,
			grupo: l.rol,
			numeroTexto: recibo?.numeroTexto ?? null,
			nombre:
				recibo?.edicion?.nombreRecibo ||
				recibo?.nombreRecibo ||
				(persona ? nombreParaRecibo(persona) : l.nombre),
			// Como sale en el recibo: si se editó a mano, lo editado (aunque sea sin DNI)
			dni: recibo?.edicion ? recibo.edicion.dni : (recibo?.dni ?? persona?.dni ?? null),
			detalleRol:
				l.rol === "profesora"
					? "Profesora"
					: l.tambienProfesora
						? "Secretaria y profesora"
						: "Secretaria",
			datosBancarios: persona?.datosBancarios ?? SIN_DATOS_BANCARIOS,
			total: totalAPagar(l, recibo),
			estado: estados.get(l.personalId) ?? "sin_generar",
		};
	});

	const filasManuales = manuales.map(
		(r): FilaPlanilla => ({
			id: r.id,
			grupo: "otros",
			numeroTexto: r.numeroTexto,
			nombre: r.nombreRecibo,
			dni: r.dni,
			detalleRol: r.categoria,
			datosBancarios: r.datosBancarios,
			total: r.total,
			estado: "generado", // los manuales siempre están generados
		}),
	);

	const todas = [...filasPersonal, ...filasManuales];
	const secciones = (["secretaria", "profesora", "otros"] as const)
		.map((grupo): SeccionPlanilla => {
			const filas = todas.filter((f) => f.grupo === grupo).sort(porNombre);
			return {
				grupo,
				titulo: TITULOS[grupo],
				filas,
				subtotal: redondearCentavos(filas.reduce((a, f) => a + f.total, 0)),
			};
		})
		.filter((s) => s.filas.length > 0);

	return {
		secciones,
		total: redondearCentavos(secciones.reduce((a, s) => a + s.subtotal, 0)),
		cantidad: todas.length,
	};
}

/**
 * El CBU/CVU en sus dos bloques (banco y sucursal · cuenta), para leerlo en papel:
 * "0110599520000012345678" → "01105995 20000012345678"
 */
export const cbuLegible = (cbu: string) =>
	/^\d{22}$/.test(cbu) ? `${cbu.slice(0, 8)} ${cbu.slice(8)}` : cbu;
