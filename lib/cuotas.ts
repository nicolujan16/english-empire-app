// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface Descuento {
	porcentaje: number;
	detalle: string;
	acumulableConGrupoFamiliar?: boolean;
}

export interface Cuota {
	id: string;
	alumnoId: string;
	alumnoDni: string;
	alumnoNombre: string;
	alumnoTipo: "adulto" | "menor";
	cursoId: string;
	cursoNombre: string;
	mes: number;
	anio: number;
	estado: "Pendiente" | "Pagado" | "Incobrable";
	esPrimerMes: boolean;
	montoPrimerMes: number | null;
	cuota1a10: number;
	cuota11enAdelante: number;
	montoPagado: number | null;
	fechaPago: string | null;
	metodoPago: string | null;
	inscripcionId: string;
	descuentos?: Descuento[];
	montoAjustado?: number | null;
	motivoAjuste?: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Devuelve el precio BASE según la fecha de pago, sin aplicar descuentos.
 * - Si es primer mes: usa montoPrimerMes
 * - Si el pago es adelantado o en término (día ≤ 10): usa cuota1a10
 * - Si el pago es tardío (día > 10): usa cuota11enAdelante
 */
export function calcularPrecioBase(cuota: Cuota): number {
	if (cuota.esPrimerMes && cuota.montoPrimerMes) {
		return cuota.montoPrimerMes;
	}

	const hoy = new Date();
	const mesActual = hoy.getMonth() + 1;
	const anioActual = hoy.getFullYear();
	const diaActual = hoy.getDate();

	const esPagoAdelantado =
		anioActual < cuota.anio ||
		(anioActual === cuota.anio && mesActual < cuota.mes);

	const esPagoEnTermino =
		anioActual === cuota.anio && mesActual === cuota.mes && diaActual <= 10;

	return esPagoAdelantado || esPagoEnTermino
		? cuota.cuota1a10
		: cuota.cuota11enAdelante;
}

/**
 * Devuelve el descuento de mayor porcentaje, o null si no hay ninguno.
 * Regla de negocio: los descuentos NO se acumulan — siempre se aplica
 * únicamente el de mayor beneficio (ej: etiqueta vs. grupo familiar).
 */
export function obtenerMejorDescuento(
	descuentos?: Descuento[],
): Descuento | null {
	if (!descuentos || descuentos.length === 0) return null;
	return descuentos.reduce((max, d) =>
		d.porcentaje > max.porcentaje ? d : max,
	);
}

/**
 * Aplica los descuentos recibidos sobre un precio base (los porcentajes se
 * suman entre sí). Como los descuentos no son acumulables, los callers deben
 * pasar a lo sumo uno: `mejorDescuento ? [mejorDescuento] : []`.
 */
export function aplicarDescuentos(
	precioBase: number,
	descuentos?: Descuento[],
): number {
	if (!descuentos || descuentos.length === 0) return precioBase;
	const totalPorcentaje = descuentos.reduce((acc, d) => acc + d.porcentaje, 0);
	return Math.round(precioBase * (1 - totalPorcentaje / 100));
}

// ─── Meses con cuota según el ciclo lectivo del curso ────────────────────────
//
// Un curso cobra cuotas solo en los meses [mesInicioCobro..finMes] del año de su ciclo
// (ver lib/ciclos.ts). Lo usan el panel, el webhook de Mercado Pago y el cron de
// functions/ (que tiene su propia copia: es otro paquete).

export interface CursoCobro {
	ciclo: number;
	mesInicioCobro?: number | null;
	inicioMes?: number | null;
	finMes?: number | null;
}

export interface MesCuota {
	mes: number;
	anio: number;
	esPrimerMes: boolean;
}

/** Primer mes con cuota (el mismo criterio que el cron) */
export const mesDesdeCobro = (c: CursoCobro) =>
	c.mesInicioCobro ?? c.inicioMes ?? 3;

/** Último mes con cuota */
export const mesHastaCobro = (c: CursoCobro) => c.finMes ?? 12;

/** ¿El curso cobra la cuota de ese mes? (mes de 1 a 12) */
export function seCobraMes(c: CursoCobro, mes: number, anio: number): boolean {
	return anio === c.ciclo && mes >= mesDesdeCobro(c) && mes <= mesHastaCobro(c);
}

const mesSiguiente = (hoy: Date) => {
	const s = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);
	return { mes: s.getMonth() + 1, anio: s.getFullYear() };
};

/**
 * Cuotas que genera una inscripción al momento de confirmarse:
 * - la del mes actual (primer mes, con el monto proporcional), si el curso la cobra;
 * - desde el día 20, la del mes siguiente (el cron ya pasó para ese mes), si la cobra.
 * Una inscripción anticipada (ej. en diciembre a un curso del año que viene) no genera
 * ninguna: las genera el cron cuando arranca el cobro del curso.
 */
export function mesesCuotasIniciales(
	c: CursoCobro,
	hoy: Date,
	incluirPrimerMes = true,
): MesCuota[] {
	const meses: MesCuota[] = [];
	const mes = hoy.getMonth() + 1;
	const anio = hoy.getFullYear();
	if (incluirPrimerMes && seCobraMes(c, mes, anio)) {
		meses.push({ mes, anio, esPrimerMes: true });
	}
	if (hoy.getDate() >= 20) {
		const sig = mesSiguiente(hoy);
		if (seCobraMes(c, sig.mes, sig.anio)) meses.push({ ...sig, esPrimerMes: false });
	}
	return meses;
}

/**
 * Cuotas de una inscripción con fecha pasada: cada mes que el curso cobra desde el de la
 * inscripción hasta el actual, y desde el día 20 también el siguiente. El primero es el
 * "primer mes" (se puede omitir con `incluirPrimerMes`).
 */
export function mesesCuotasRetroactivas(
	c: CursoCobro,
	fechaInscripcion: Date,
	hoy: Date,
	incluirPrimerMes = true,
): MesCuota[] {
	const meses: MesCuota[] = [];
	const desde = fechaInscripcion.getFullYear() * 12 + fechaInscripcion.getMonth();
	const hasta = hoy.getFullYear() * 12 + hoy.getMonth();
	let primero = true;
	for (let mes = mesDesdeCobro(c); mes <= mesHastaCobro(c); mes++) {
		const indice = c.ciclo * 12 + (mes - 1);
		if (indice < desde || indice > hasta) continue;
		if (!(primero && !incluirPrimerMes)) {
			meses.push({ mes, anio: c.ciclo, esPrimerMes: primero });
		}
		primero = false;
	}
	if (hoy.getDate() >= 20) {
		const sig = mesSiguiente(hoy);
		if (seCobraMes(c, sig.mes, sig.anio)) meses.push({ ...sig, esPrimerMes: false });
	}
	return meses;
}

/**
 * Precio final que debe pagar el usuario por una cuota pendiente:
 * - Si tiene un monto ajustado manualmente, ese monto manda.
 * - Si no, precio base según fecha + el mejor descuento (sin acumular).
 */
export function calcularMontoPendiente(cuota: Cuota): number {
	if (cuota.montoAjustado != null) return cuota.montoAjustado;
	const base = calcularPrecioBase(cuota);
	const mejorDescuento = obtenerMejorDescuento(cuota.descuentos);
	return aplicarDescuentos(base, mejorDescuento ? [mejorDescuento] : []);
}
