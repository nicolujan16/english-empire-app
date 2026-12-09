"use client";

/**
 * Pedidos de un día (Carga de datos → Registro): los pendientes de confirmar, y los
 * propios que el director rechazó (con su comentario). Cada secretaria puede cancelar
 * los suyos mientras están pendientes. El director ve un link a Confirmaciones.
 */
import React, { useState } from "react";
import Link from "next/link";
import { Hourglass, Loader2, Send, X, XCircle } from "lucide-react";
import { useAdminAuth } from "@/context/AdminAuthContext";
import { fechaHoraCorta } from "@/lib/asistencia/fechas";
import { useRutasAsistencia } from "@/lib/asistencia/rutas";
import {
	ETIQUETA_TIPO,
	cancelarSolicitud,
	resumenSolicitud,
	usuarioActual,
	type Solicitud,
} from "@/lib/asistencia/solicitudes";
import { mensajeDeError, type Notificar } from "./ui";

/** Aviso dentro de los formularios: lo que se guarde va como pedido */
export function AvisoPedido() {
	return (
		<p className="text-xs text-indigo-800 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2 flex items-start gap-1.5">
			<Send className="w-3.5 h-3.5 shrink-0 mt-px" />
			<span>
				Esto se manda como <strong>pedido</strong>: no cuenta hasta que el director lo
				confirme.
			</span>
		</p>
	);
}

export default function PedidosDelDia({
	pedidos,
	esDirector,
	notificar,
}: {
	pedidos: Solicitud[];
	esDirector: boolean;
	notificar: Notificar;
}) {
	const { adminData } = useAdminAuth();
	const rutasAsistencia = useRutasAsistencia();
	const yo = usuarioActual(adminData?.nombre);
	const [cancelando, setCancelando] = useState<string | null>(null);

	const pendientes = pedidos.filter((p) => p.estado === "Pendiente");
	// Los rechazos se le muestran a quien los pidió, para que sepa por qué
	const rechazados = esDirector
		? []
		: pedidos.filter((p) => p.estado === "Rechazada" && p.solicitadaPor.uid === yo.uid);
	if (pendientes.length === 0 && rechazados.length === 0) return null;

	const cancelar = async (p: Solicitud) => {
		setCancelando(p.id);
		try {
			await cancelarSolicitud(p, yo);
			notificar("Pedido cancelado.");
		} catch (e) {
			notificar(mensajeDeError(e), "error");
		} finally {
			setCancelando(null);
		}
	};

	return (
		<div className="space-y-3">
			{pendientes.length > 0 && (
				<div className="bg-amber-50/60 border border-amber-200 rounded-xl p-4 space-y-2">
					<div className="flex items-center justify-between gap-3">
						<p className="text-sm font-bold text-amber-800 flex items-center gap-2">
							<Hourglass className="w-4 h-4" />
							{pendientes.length === 1
								? "1 pedido esperando confirmación"
								: `${pendientes.length} pedidos esperando confirmación`}
						</p>
						{esDirector && (
							<Link
								href={rutasAsistencia.confirmaciones()}
								className="text-xs font-bold text-[#252d62] hover:text-[#4338ca]"
							>
								Ir a Confirmaciones →
							</Link>
						)}
					</div>
					<ul className="space-y-1.5">
						{pendientes.map((p) => (
							<li
								key={p.id}
								className="bg-white border border-amber-100 rounded-lg px-3 py-2 flex items-center justify-between gap-3"
							>
								<div className="min-w-0">
									<p className="text-sm text-gray-800">
										<span className="font-semibold">{ETIQUETA_TIPO[p.datos.tipo]}:</span>{" "}
										{resumenSolicitud(p.datos)}
									</p>
									<p className="text-xs text-gray-500">
										Pedido por {p.solicitadaPor.nombre || p.solicitadaPor.email}
										{p.creadaEn && ` · ${fechaHoraCorta(p.creadaEn)}`}
									</p>
								</div>
								{p.solicitadaPor.uid === yo.uid && (
									<button
										type="button"
										onClick={() => cancelar(p)}
										disabled={cancelando !== null}
										className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 shrink-0"
									>
										{cancelando === p.id ? (
											<Loader2 className="w-3.5 h-3.5 animate-spin" />
										) : (
											<X className="w-3.5 h-3.5" />
										)}
										Cancelar
									</button>
								)}
							</li>
						))}
					</ul>
				</div>
			)}

			{rechazados.length > 0 && (
				<div className="bg-red-50/60 border border-red-200 rounded-xl p-4 space-y-2">
					<p className="text-sm font-bold text-red-800 flex items-center gap-2">
						<XCircle className="w-4 h-4" /> El director rechazó{" "}
						{rechazados.length === 1 ? "un pedido tuyo" : `${rechazados.length} pedidos tuyos`}
					</p>
					<ul className="space-y-1.5">
						{rechazados.map((p) => (
							<li key={p.id} className="bg-white border border-red-100 rounded-lg px-3 py-2">
								<p className="text-sm text-gray-800">
									<span className="font-semibold">{ETIQUETA_TIPO[p.datos.tipo]}:</span>{" "}
									{resumenSolicitud(p.datos)}
								</p>
								<p className="text-xs text-red-700">
									{p.comentario ? `“${p.comentario}”` : "Sin comentario."}
									{p.resueltaEn && ` · ${fechaHoraCorta(p.resueltaEn)}`}
								</p>
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}
