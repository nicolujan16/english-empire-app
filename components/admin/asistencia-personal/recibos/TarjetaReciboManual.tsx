"use client";

/**
 * Tarjeta de un recibo manual (categoría "Otros"): sus renglones, el total y las
 * acciones. Siempre está generado: no sale de un cálculo, así que nunca queda
 * desactualizado; solo puede faltarle la imagen si se cortó la conexión al guardarlo.
 */
import React from "react";
import {
	AlertCircle,
	AlertTriangle,
	CheckCircle2,
	Eye,
	FilePen,
	ImageUp,
	Loader2,
	Share2,
	Tag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPesos } from "@/lib/asistencia/dinero";
import { fechaHoraCorta, iniciales, nombrePeriodo } from "@/lib/asistencia/fechas";
import type { ReciboManual } from "@/lib/asistencia/tipos";

export default function TarjetaReciboManual({
	recibo,
	generando,
	error,
	onGuardarImagen,
	onVerDetalle,
	onEditar,
	onCompartir,
}: {
	recibo: ReciboManual;
	generando: boolean;
	error?: string;
	onGuardarImagen: () => void;
	onVerDetalle: () => void;
	onEditar: () => void;
	/** Compartir por WhatsApp o email (solo con la imagen guardada) */
	onCompartir: () => void;
}) {
	const faltaImagen = recibo.imagenVersion !== recibo.version;

	return (
		<div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
			{/* Encabezado */}
			<div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50 flex items-start justify-between gap-3">
				<div className="flex items-center gap-3 min-w-0">
					<div className="w-10 h-10 rounded-full bg-teal-700 text-white flex items-center justify-center font-bold text-sm tracking-widest shrink-0">
						{iniciales(recibo.nombreRecibo.replace(",", ""))}
					</div>
					<div className="min-w-0">
						<p className="font-bold text-gray-900 truncate">{recibo.nombreRecibo}</p>
						<span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
							<Tag className="w-3 h-3" /> {recibo.categoria}
						</span>
					</div>
				</div>
				<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 bg-green-50 text-green-700">
					<CheckCircle2 className="w-3 h-3" /> Generado
				</span>
			</div>

			{/* Recibo */}
			<div className="p-5 space-y-4 flex-1">
				<dl className="space-y-2">
					<div className="flex items-baseline justify-between gap-3 text-sm">
						<dt className="text-gray-500">Período</dt>
						<dd className="font-medium text-gray-900 text-right">
							{nombrePeriodo(recibo.periodo)}
						</dd>
					</div>
					{recibo.lineas.map((x, i) => (
						<div key={i} className="flex items-baseline justify-between gap-3 text-sm">
							<dt className="text-gray-500 min-w-0 truncate">
								{x.concepto}
								{x.cantidad && <span className="text-gray-400"> · {x.cantidad}</span>}
							</dt>
							<dd
								className={`font-medium text-right shrink-0 ${x.total < 0 ? "text-red-700" : "text-gray-900"}`}
							>
								{formatPesos(x.total)}
							</dd>
						</div>
					))}
				</dl>

				<div className="pt-3 border-t border-dashed border-gray-200 flex items-baseline justify-between gap-3">
					<p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
						Total a cobrar
					</p>
					<p className="text-2xl font-black text-[#252d62]">{formatPesos(recibo.total)}</p>
				</div>

				<p className="text-xs text-gray-400">
					{recibo.numeroTexto ? `N° ${recibo.numeroTexto} · ` : ""}
					Cargado a mano
					{recibo.generadoEn ? ` el ${fechaHoraCorta(recibo.generadoEn)}` : ""} · versión{" "}
					{recibo.version}
					{recibo.enviadoA && (
						<span className="block">
							Enviado por email a {recibo.enviadoA}
							{recibo.enviadoEn ? ` el ${fechaHoraCorta(recibo.enviadoEn)}` : ""}
						</span>
					)}
				</p>
				{faltaImagen && (
					<p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 flex items-start gap-1.5">
						<AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
						Los datos están guardados, pero falta la imagen del recibo.
					</p>
				)}
				{error && (
					<p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
						<AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {error}
					</p>
				)}
			</div>

			{/* Acciones */}
			<div className="p-4 border-t border-gray-100 grid grid-cols-2 gap-2">
				<Button
					variant="ghost"
					onClick={onEditar}
					disabled={generando}
					className="col-span-2 text-[#252d62] hover:bg-indigo-50 font-bold rounded-xl flex items-center justify-center gap-2"
				>
					<FilePen className="w-4 h-4" /> Editar recibo
				</Button>
				<Button
					variant="outline"
					onClick={onVerDetalle}
					disabled={generando}
					className="border-gray-200 text-gray-700 hover:bg-gray-50 font-bold py-5 rounded-xl flex items-center justify-center gap-2"
				>
					<Eye className="w-4 h-4" /> Ver detalle
				</Button>
				<Button
					onClick={faltaImagen ? onGuardarImagen : onCompartir}
					disabled={generando}
					variant={faltaImagen ? "default" : "outline"}
					className={`font-bold py-5 rounded-xl flex items-center justify-center gap-2 ${
						faltaImagen
							? "bg-[#252d62] hover:bg-[#1a2046] text-white"
							: "border-green-600 text-green-700 hover:bg-green-50"
					}`}
				>
					{generando ? (
						<Loader2 className="w-4 h-4 animate-spin" />
					) : faltaImagen ? (
						<ImageUp className="w-4 h-4" />
					) : (
						<Share2 className="w-4 h-4" />
					)}
					{generando ? "Generando..." : faltaImagen ? "Guardar imagen" : "Compartir"}
				</Button>
			</div>
		</div>
	);
}
