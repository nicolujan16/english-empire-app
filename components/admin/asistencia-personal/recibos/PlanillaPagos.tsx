"use client";

/**
 * Planilla de pagos del mes (solo director): una tabla con los datos de cada persona y
 * lo que cobra, para ir pagando de a uno. Dos vistas de lo mismo:
 * - TablaPlanilla: en pantalla, con botones para copiar el alias y el CBU.
 * - PlanillaImpresa: lo que sale al imprimir (A4).
 * Las filas las arma armarPlanilla (lib/asistencia/planillaPagos.ts).
 */
import React, { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Landmark } from "lucide-react";
import { formatPesos } from "@/lib/asistencia/dinero";
import { nombrePeriodo } from "@/lib/asistencia/fechas";
import type { EstadoRecibo } from "@/lib/asistencia/liquidacion";
import {
	cbuLegible,
	type FilaPlanilla,
	type SeccionPlanilla,
} from "@/lib/asistencia/planillaPagos";
import { dniConPuntos } from "@/lib/asistencia/reciboImpreso";

export interface PlanillaArmada {
	secciones: SeccionPlanilla[];
	total: number;
	cantidad: number;
}

const ESTADO_PENDIENTE: Partial<Record<EstadoRecibo, { texto: string; clase: string }>> = {
	sin_generar: { texto: "Sin generar", clase: "bg-gray-100 text-gray-500" },
	desactualizado: { texto: "Desactualizado", clase: "bg-amber-50 text-amber-700" },
};

/** Recibos que todavía pueden cambiar de monto */
const filasPendientes = (secciones: SeccionPlanilla[]) =>
	secciones.flatMap((s) => s.filas).filter((f) => f.estado !== "generado").length;

/** Botón chico para copiar el alias o el CBU y pegarlo en el home banking */
function Copiable({ texto, mostrar, mono }: { texto: string; mostrar: string; mono?: boolean }) {
	const [copiado, setCopiado] = useState(false);
	const copiar = async () => {
		try {
			await navigator.clipboard.writeText(texto);
			setCopiado(true);
			setTimeout(() => setCopiado(false), 1500);
		} catch {
			// Sin permiso para el portapapeles: queda el texto para copiarlo a mano
		}
	};
	return (
		<button
			type="button"
			onClick={copiar}
			title="Copiar"
			className="group inline-flex items-center gap-1.5 max-w-full text-left rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-gray-100 transition-colors"
		>
			<span className={`truncate ${mono ? "font-mono text-xs" : ""}`}>{mostrar}</span>
			{copiado ? (
				<Check className="w-3.5 h-3.5 text-green-600 shrink-0" />
			) : (
				<Copy className="w-3.5 h-3.5 text-gray-300 group-hover:text-gray-500 shrink-0" />
			)}
		</button>
	);
}

function CeldaBancaria({ fila }: { fila: FilaPlanilla }) {
	const { alias, cbu } = fila.datosBancarios;
	if (!alias && !cbu) return <span className="text-xs text-gray-300">Sin datos</span>;
	return (
		<div className="flex flex-col items-start gap-0.5 min-w-0">
			{alias && <Copiable texto={alias} mostrar={alias} />}
			{cbu && <Copiable texto={cbu} mostrar={cbuLegible(cbu)} mono />}
		</div>
	);
}

export function TablaPlanilla({
	planilla,
	rutaDatosBancarios,
}: {
	planilla: PlanillaArmada;
	rutaDatosBancarios: string;
}) {
	const pendientes = filasPendientes(planilla.secciones);
	return (
		<div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
			{pendientes > 0 && (
				<div className="px-5 py-3 bg-amber-50 border-b border-amber-100 flex items-start gap-2 text-xs text-amber-800">
					<AlertTriangle className="w-4 h-4 shrink-0" />
					<span>
						{pendientes} recibo{pendientes === 1 ? "" : "s"} sin generar o
						desactualizado{pendientes === 1 ? "" : "s"}: el monto todavía puede
						cambiar. Generalo{pendientes === 1 ? "" : "s"} antes de pagar.
					</span>
				</div>
			)}
			<div className="overflow-x-auto">
				<table className="w-full text-sm">
					<thead>
						<tr className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100">
							<th className="px-5 py-3 w-24">N° recibo</th>
							<th className="px-3 py-3">Apellido y nombre</th>
							<th className="px-3 py-3 w-28">DNI</th>
							<th className="px-3 py-3">
								<span className="inline-flex items-center gap-1.5">
									Alias / CBU
									<Link
										href={rutaDatosBancarios}
										title="Cargar datos bancarios"
										className="text-gray-400 hover:text-[#252d62]"
									>
										<Landmark className="w-3.5 h-3.5" />
									</Link>
								</span>
							</th>
							<th className="px-5 py-3 text-right w-36">Total a cobrar</th>
						</tr>
					</thead>
					{planilla.secciones.map((s) => (
						<tbody key={s.grupo} className="border-b border-gray-100 last:border-b-0">
							<tr className="bg-gray-50">
								<td
									colSpan={4}
									className="px-5 py-2 text-xs font-bold text-[#252d62] uppercase tracking-wider"
								>
									{s.titulo}{" "}
									<span className="font-medium text-gray-400 normal-case tracking-normal">
										· {s.filas.length}
									</span>
								</td>
								<td className="px-5 py-2 text-right text-xs font-bold text-[#252d62]">
									{formatPesos(s.subtotal)}
								</td>
							</tr>
							{s.filas.map((f) => {
								const pendiente = ESTADO_PENDIENTE[f.estado];
								return (
									<tr key={f.id} className="border-t border-gray-50 align-top">
										<td className="px-5 py-3 font-mono text-xs text-gray-500">
											{f.numeroTexto ?? "—"}
										</td>
										<td className="px-3 py-3">
											<p className="font-semibold text-gray-900">{f.nombre}</p>
											<p className="text-xs text-gray-400 flex items-center gap-1.5 flex-wrap">
												{f.detalleRol}
												{pendiente && (
													<span
														className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${pendiente.clase}`}
													>
														{pendiente.texto}
													</span>
												)}
											</p>
										</td>
										<td className="px-3 py-3 text-gray-600 whitespace-nowrap">
											{f.dni ? dniConPuntos(f.dni) : <span className="text-gray-300">—</span>}
										</td>
										<td className="px-3 py-3 text-gray-700 max-w-[16rem]">
											<CeldaBancaria fila={f} />
										</td>
										<td className="px-5 py-3 text-right font-bold text-gray-900 whitespace-nowrap">
											{formatPesos(f.total)}
										</td>
									</tr>
								);
							})}
						</tbody>
					))}
					<tfoot>
						<tr className="bg-[#252d62] text-white">
							<td colSpan={4} className="px-5 py-3 text-sm font-bold">
								Total a pagar · {planilla.cantidad} recibo
								{planilla.cantidad === 1 ? "" : "s"}
							</td>
							<td className="px-5 py-3 text-right text-base font-bold whitespace-nowrap">
								{formatPesos(planilla.total)}
							</td>
						</tr>
					</tfoot>
				</table>
			</div>
		</div>
	);
}

const celda = "border border-gray-400 px-1.5 py-1 align-top";

/**
 * Lo que sale al imprimir: oculta en pantalla (`hidden print:block`). Para que salga
 * sola, el resto de la página va con `print:hidden`.
 */
export function PlanillaImpresa({
	planilla,
	periodo,
	alcance,
}: {
	planilla: PlanillaArmada;
	periodo: string;
	/** Qué personal incluye, si no es todo (ej.: "Solo secretarias") */
	alcance: string | null;
}) {
	const pendientes = filasPendientes(planilla.secciones);
	const impreso = new Date().toLocaleDateString("es-AR", {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
	});
	return (
		<div className="hidden print:block bg-white text-black text-[10px] leading-snug">
			<style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>

			<div className="flex items-end justify-between border-b-2 border-[#252d62] pb-2 mb-3">
				{/* eslint-disable-next-line @next/next/no-img-element */}
				<img src="/logo-empire.png" alt="English Empire Institute" className="h-14 w-auto -ml-2" />
				<div className="text-right">
					<p className="text-base font-bold uppercase tracking-wide text-[#252d62]">
						Planilla de pagos al personal
					</p>
					<p className="text-sm font-semibold">{nombrePeriodo(periodo)}</p>
					<p className="text-gray-600">
						{alcance ? `${alcance} · ` : ""}Impreso el {impreso}
					</p>
				</div>
			</div>

			<table className="w-full border-collapse">
				<thead>
					<tr className="bg-gray-100 text-left">
						<th className={`${celda} w-[11%]`}>N° recibo</th>
						<th className={`${celda} w-[32%]`}>Apellido y nombre</th>
						<th className={`${celda} w-[13%]`}>DNI</th>
						<th className={`${celda} w-[28%]`}>Alias / CBU</th>
						<th className={`${celda} w-[16%] text-right`}>Total a cobrar</th>
					</tr>
				</thead>
				{planilla.secciones.map((s) => (
					<tbody key={s.grupo}>
						<tr className="bg-gray-50 break-inside-avoid">
							<td colSpan={4} className={`${celda} font-bold uppercase`}>
								{s.titulo} ({s.filas.length})
							</td>
							<td className={`${celda} text-right font-bold`}>{formatPesos(s.subtotal)}</td>
						</tr>
						{s.filas.map((f) => (
							<tr key={f.id} className="break-inside-avoid">
								<td className={`${celda} font-mono`}>
									{f.numeroTexto ?? "—"}
									{f.estado !== "generado" && " *"}
								</td>
								<td className={celda}>
									<p className="font-semibold">{f.nombre}</p>
									<p className="text-gray-600">{f.detalleRol}</p>
								</td>
								<td className={celda}>{f.dni ? dniConPuntos(f.dni) : ""}</td>
								<td className={`${celda} break-all`}>
									{f.datosBancarios.alias && <p>{f.datosBancarios.alias}</p>}
									{f.datosBancarios.cbu && (
										<p className="font-mono">{cbuLegible(f.datosBancarios.cbu)}</p>
									)}
								</td>
								<td className={`${celda} text-right font-bold whitespace-nowrap`}>
									{formatPesos(f.total)}
								</td>
							</tr>
						))}
					</tbody>
				))}
				<tfoot className="[display:table-row-group]">
					<tr className="bg-gray-100 break-inside-avoid">
						<td colSpan={4} className={`${celda} font-bold uppercase`}>
							Total a pagar ({planilla.cantidad} recibo{planilla.cantidad === 1 ? "" : "s"})
						</td>
						<td className={`${celda} text-right font-bold text-xs whitespace-nowrap`}>
							{formatPesos(planilla.total)}
						</td>
					</tr>
				</tfoot>
			</table>

			{pendientes > 0 && (
				<p className="mt-2 text-gray-700">
					* Recibo sin generar o desactualizado al imprimir: el monto puede cambiar.
				</p>
			)}

			<div className="mt-14 flex justify-end break-inside-avoid">
				<div className="w-64 border-t border-black pt-1 text-center">
					Firma y aclaración del director
				</div>
			</div>
		</div>
	);
}
