"use client";

/**
 * Partes del formulario de un recibo cargado a mano, compartidas por "Editar recibo"
 * (secretarias y profesoras) y "Nuevo recibo manual" (otras personas): datos de la
 * persona, renglones y vista previa con el diseño impreso.
 */
import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { formatPesos } from "@/lib/asistencia/dinero";
import { totalDeLineas, type DatosReciboImpreso } from "@/lib/asistencia/reciboImpreso";
import type { LineaRecibo } from "@/lib/asistencia/tipos";
import { Campo, inputClase } from "../carga/ui";
import DisenoRecibo from "./DisenoRecibo";

/** Renglón mientras se edita: los montos como texto, para poder escribir "1.500,50" */
export interface LineaForm {
	clave: number;
	concepto: string;
	cantidad: string;
	precio: string;
	total: string;
}

let siguienteClave = 1;
export const aLineaForm = (l: LineaRecibo): LineaForm => ({
	clave: siguienteClave++,
	concepto: l.concepto,
	cantidad: l.cantidad,
	precio: String(l.precio),
	total: String(l.total),
});

export const lineaVacia = () => aLineaForm({ concepto: "", cantidad: "", precio: 0, total: 0 });

/** "1.500,50" o "1500.50" → 1500.5; vacío → 0; inválido → NaN */
const leerMonto = (t: string) => {
	const s = t.trim();
	if (!s) return 0;
	const normal = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
	return Number(normal);
};

const aLinea = (l: LineaForm): LineaRecibo => ({
	concepto: l.concepto.trim(),
	cantidad: l.cantidad.trim(),
	precio: Math.round(leerMonto(l.precio) * 100) / 100,
	total: Math.round(leerMonto(l.total) * 100) / 100,
});

export interface FormRecibo {
	nombreRecibo: string;
	dni: string;
	fechaEmision: string;
	lineas: LineaForm[];
}

export const formDesde = (
	d: Pick<DatosReciboImpreso, "nombreRecibo" | "dni" | "fechaEmision" | "lineas">,
): FormRecibo => ({
	nombreRecibo: d.nombreRecibo,
	dni: d.dni ?? "",
	fechaEmision: d.fechaEmision,
	lineas: d.lineas.map(aLineaForm),
});

/** Lo que se guarda y se imprime: nombre, DNI (solo dígitos), fecha, renglones y total */
export function datosDelForm(form: FormRecibo) {
	const lineas = form.lineas.map(aLinea);
	return {
		nombreRecibo: form.nombreRecibo.trim(),
		dni: form.dni.replace(/\D/g, "") || null,
		fechaEmision: form.fechaEmision,
		lineas,
		total: totalDeLineas(lineas),
	};
}

/** Qué falta o está mal en el formulario (null = se puede guardar) */
export function problemaDelForm(form: FormRecibo): string | null {
	const montoInvalido = form.lineas.some(
		(x) => !Number.isFinite(leerMonto(x.precio)) || !Number.isFinite(leerMonto(x.total)),
	);
	return !form.nombreRecibo.trim()
		? "Completá el nombre que va en el recibo."
		: !/^\d{4}-\d{2}-\d{2}$/.test(form.fechaEmision)
			? "Elegí la fecha de emisión."
			: form.lineas.length === 0
				? "El recibo tiene que tener al menos un renglón."
				: form.lineas.some((x) => !x.concepto.trim())
					? "Hay un renglón sin concepto."
					: montoInvalido
						? "Revisá los montos: hay alguno que no es un número."
						: null;
}

type SetForm = React.Dispatch<React.SetStateAction<FormRecibo>>;

/** Nombre, DNI y fecha de emisión */
export function CamposDatos({ form, setForm }: { form: FormRecibo; setForm: SetForm }) {
	return (
		<div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_10rem_11rem] gap-4">
			<Campo label="Nombre en el recibo" hint="Como va impreso: Apellido, Nombre">
				<input
					value={form.nombreRecibo}
					onChange={(e) => setForm((f) => ({ ...f, nombreRecibo: e.target.value }))}
					className={inputClase}
				/>
			</Campo>
			<Campo label="DNI">
				<input
					inputMode="numeric"
					value={form.dni}
					onChange={(e) => setForm((f) => ({ ...f, dni: e.target.value }))}
					placeholder="Sin DNI"
					className={inputClase}
				/>
			</Campo>
			<Campo label="Fecha de emisión">
				<input
					type="date"
					value={form.fechaEmision}
					onChange={(e) => setForm((f) => ({ ...f, fechaEmision: e.target.value }))}
					className={inputClase}
				/>
			</Campo>
		</div>
	);
}

/** Renglones del recibo: concepto, cantidad, precio y total (a mano) */
export function EditorRenglones({
	form,
	setForm,
	accion,
}: {
	form: FormRecibo;
	setForm: SetForm;
	/** Botón extra al lado del título (ej.: "Restablecer") */
	accion?: React.ReactNode;
}) {
	const setLinea = (clave: number, cambios: Partial<LineaForm>) =>
		setForm((f) => ({
			...f,
			lineas: f.lineas.map((x) => (x.clave === clave ? { ...x, ...cambios } : x)),
		}));

	return (
		<div className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<label className="text-sm font-semibold text-gray-700">Renglones</label>
				{accion}
			</div>

			<div className="hidden md:grid grid-cols-[minmax(0,1fr)_7rem_8rem_8rem_2.25rem] gap-2 px-1 text-[11px] font-bold uppercase tracking-wider text-gray-400">
				<span>Concepto</span>
				<span>Cantidad</span>
				<span>Precio</span>
				<span>Total</span>
				<span />
			</div>
			{form.lineas.map((x) => (
				<div
					key={x.clave}
					className="grid grid-cols-2 md:grid-cols-[minmax(0,1fr)_7rem_8rem_8rem_2.25rem] gap-2 p-2 bg-gray-50 border border-gray-100 rounded-xl"
				>
					<input
						value={x.concepto}
						onChange={(e) => setLinea(x.clave, { concepto: e.target.value })}
						placeholder="Concepto"
						aria-label="Concepto"
						className={`${inputClase} col-span-2 md:col-span-1`}
					/>
					<input
						value={x.cantidad}
						onChange={(e) => setLinea(x.clave, { cantidad: e.target.value })}
						placeholder="Ej.: 8 AL"
						aria-label="Cantidad"
						className={inputClase}
					/>
					<input
						inputMode="decimal"
						value={x.precio}
						onChange={(e) => setLinea(x.clave, { precio: e.target.value })}
						placeholder="0"
						aria-label="Precio"
						className={`${inputClase} text-right`}
					/>
					<input
						inputMode="decimal"
						value={x.total}
						onChange={(e) => setLinea(x.clave, { total: e.target.value })}
						placeholder="0"
						aria-label="Total"
						className={`${inputClase} text-right font-semibold`}
					/>
					<button
						type="button"
						onClick={() =>
							setForm((f) => ({ ...f, lineas: f.lineas.filter((y) => y.clave !== x.clave) }))
						}
						className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors justify-self-end"
						aria-label="Quitar renglón"
					>
						<Trash2 className="w-4 h-4" />
					</button>
				</div>
			))}
			<button
				type="button"
				onClick={() => setForm((f) => ({ ...f, lineas: [...f.lineas, lineaVacia()] }))}
				className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-dashed border-gray-300 text-sm font-bold text-[#252d62] hover:bg-indigo-50 transition-colors"
			>
				<Plus className="w-4 h-4" /> Agregar renglón
			</button>
			<p className="text-xs text-gray-400">
				El total de cada renglón se escribe a mano (no se multiplica solo). Para
				descontar algo, poné el total en negativo (ej.: -5000).
			</p>
		</div>
	);
}

/** "Total del recibo" con una aclaración opcional debajo */
export function TotalRecibo({ total, nota }: { total: number; nota?: React.ReactNode }) {
	return (
		<div className="flex items-baseline justify-between gap-3 pt-3 border-t border-dashed border-gray-200">
			<p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
				Total del recibo
			</p>
			<div className="text-right">
				<p className="text-2xl font-black text-[#252d62]">{formatPesos(total)}</p>
				{nota && <p className="text-xs text-gray-400">{nota}</p>}
			</div>
		</div>
	);
}

/** El recibo como se imprime, achicado */
export function VistaPreviaRecibo({ datos }: { datos: DatosReciboImpreso }) {
	return (
		<div className="xl:sticky xl:top-0 self-start">
			<p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2">
				Vista previa
			</p>
			<div className="border border-gray-200 rounded-lg shadow-sm overflow-hidden bg-white w-fit mx-auto">
				<div style={{ zoom: 0.62 }}>
					<DisenoRecibo datos={datos} />
				</div>
			</div>
		</div>
	);
}
