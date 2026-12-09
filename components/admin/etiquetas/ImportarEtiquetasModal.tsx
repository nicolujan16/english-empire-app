"use client";

/**
 * "Copiar etiquetas desde 2026": elige etiquetas de un ciclo y las importa a otro
 * (lib/services/etiquetasServices.ts). Arrancan todas seleccionadas, salvo las que ya
 * existen en el ciclo destino. Con la casilla marcada, los alumnos que tienen la etiqueta
 * original también reciben la nueva.
 */
import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, CopyPlus, Loader2, Tag, Users, X } from "lucide-react";
import { collection, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import { Button } from "@/components/ui/button";
import { esEtiquetaDelCiclo, idEtiquetaNueva } from "@/lib/etiquetas";
import {
	importarEtiquetas,
	type EtiquetaParaImportar,
	type ResultadoImportacion,
} from "@/lib/services/etiquetasServices";

const COLORES_BADGE: Record<string, string> = {
	emerald: "bg-emerald-100 text-emerald-700 border-emerald-200",
	blue: "bg-blue-100 text-blue-700 border-blue-200",
	violet: "bg-violet-100 text-violet-700 border-violet-200",
	amber: "bg-amber-100 text-amber-700 border-amber-200",
	rose: "bg-rose-100 text-rose-700 border-rose-200",
	cyan: "bg-cyan-100 text-cyan-700 border-cyan-200",
	gray: "bg-gray-100 text-gray-700 border-gray-200",
};

const textoDescuentos = (e: EtiquetaParaImportar) =>
	[
		e.descuentoInscripcion ? `${e.descuentoInscripcion}% inscripción` : null,
		e.descuentoCuota ? `${e.descuentoCuota}% cuotas` : null,
	]
		.filter(Boolean)
		.join(" · ") || "Sin descuento";

interface Props {
	isOpen: boolean;
	onClose: () => void;
	/** Se llama después de importar, para recargar la lista */
	onImportadas: () => void;
	cicloOrigen: number;
	cicloDestino: number;
	/** Ids de las etiquetas que ya tiene el ciclo destino */
	idsDestino: ReadonlySet<string>;
}

export default function ImportarEtiquetasModal({
	isOpen,
	onClose,
	onImportadas,
	cicloOrigen,
	cicloDestino,
	idsDestino,
}: Props) {
	const [origen, setOrigen] = useState<EtiquetaParaImportar[] | null>(null);
	const [errorCarga, setErrorCarga] = useState<string | null>(null);
	const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
	const [copiarAlumnos, setCopiarAlumnos] = useState(true);
	const [importando, setImportando] = useState(false);
	const [progreso, setProgreso] = useState<{ hechas: number; total: number } | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);

	const yaImportada = useMemo(
		() => (e: EtiquetaParaImportar) =>
			idsDestino.has(idEtiquetaNueva(e.nombre, cicloDestino)),
		[idsDestino, cicloDestino],
	);

	// Al abrir: etiquetas del ciclo de origen, todas seleccionadas (menos las ya importadas)
	useEffect(() => {
		if (!isOpen) return;
		let vigente = true;
		getDocs(collection(db, "EtiquetasDescuento"))
			.then((snap) => {
				if (!vigente) return;
				const lista: EtiquetaParaImportar[] = snap.docs
					.filter((d) => esEtiquetaDelCiclo(d.data(), cicloOrigen))
					.map((d) => {
						const data = d.data();
						return {
							id: d.id,
							nombre: data.nombre ?? d.id,
							descripcion: data.descripcion ?? null,
							color: data.color ?? "gray",
							descuentoInscripcion: data.descuentoInscripcion ?? null,
							descuentoCuota: data.descuentoCuota ?? null,
							acumulableConGrupoFamiliar: data.acumulableConGrupoFamiliar ?? false,
							activa: data.activa !== false,
						};
					})
					.sort(
						(a, b) =>
							Number(b.activa) - Number(a.activa) || a.nombre.localeCompare(b.nombre),
					);
				setOrigen(lista);
				setSeleccion(new Set(lista.filter((e) => !yaImportada(e)).map((e) => e.id)));
				setErrorCarga(null);
			})
			.catch(() => vigente && setErrorCarga("No se pudieron cargar las etiquetas."));
		return () => {
			vigente = false;
		};
	}, [isOpen, cicloOrigen, yaImportada]);

	const cerrar = () => {
		if (importando) return;
		setOrigen(null);
		setResultado(null);
		setError(null);
		setProgreso(null);
		setCopiarAlumnos(true);
		onClose();
	};

	const disponibles = (origen ?? []).filter((e) => !yaImportada(e));
	const todasMarcadas =
		disponibles.length > 0 && disponibles.every((e) => seleccion.has(e.id));

	const alternar = (id: string) =>
		setSeleccion((prev) => {
			const n = new Set(prev);
			if (n.has(id)) n.delete(id);
			else n.add(id);
			return n;
		});

	const alternarTodas = () =>
		setSeleccion(todasMarcadas ? new Set() : new Set(disponibles.map((e) => e.id)));

	const importar = async () => {
		const elegidas = disponibles.filter((e) => seleccion.has(e.id));
		if (elegidas.length === 0) return;
		setImportando(true);
		setError(null);
		try {
			const r = await importarEtiquetas(
				elegidas,
				cicloDestino,
				copiarAlumnos,
				(hechas, total) => setProgreso({ hechas, total }),
			);
			setResultado(r);
			onImportadas();
		} catch (e) {
			console.error("Error importando etiquetas:", e);
			setError(
				"Hubo un error al importar. Las que ya se importaron quedan; podés volver a intentar con el resto.",
			);
			onImportadas();
		} finally {
			setImportando(false);
			setProgreso(null);
		}
	};

	return (
		<AnimatePresence>
			{isOpen && (
				<>
					<motion.div
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						onClick={cerrar}
						className="fixed inset-0 bg-[#252d62]/80 backdrop-blur-sm z-50"
					/>
					<div className="fixed inset-0 z-50 flex items-center justify-center p-4">
						<motion.div
							initial={{ opacity: 0, scale: 0.95, y: 20 }}
							animate={{ opacity: 1, scale: 1, y: 0 }}
							exit={{ opacity: 0, scale: 0.95, y: 20 }}
							transition={{ duration: 0.2 }}
							className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
						>
							{/* Header */}
							<div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50 shrink-0">
								<div className="flex items-center gap-3">
									<div className="w-9 h-9 rounded-xl bg-[#252d62] flex items-center justify-center">
										<CopyPlus className="w-4 h-4 text-white" />
									</div>
									<div>
										<h2 className="text-lg font-bold text-[#252d62]">
											Copiar etiquetas desde {cicloOrigen}
										</h2>
										<p className="text-xs text-gray-500">
											Elegí las que querés usar en {cicloDestino}
										</p>
									</div>
								</div>
								<button
									onClick={cerrar}
									disabled={importando}
									className="text-gray-400 hover:bg-gray-200 p-1 rounded-full transition-colors"
									aria-label="Cerrar"
								>
									<X className="w-5 h-5" />
								</button>
							</div>

							{/* Cuerpo */}
							<div className="p-6 overflow-y-auto space-y-4">
								{resultado ? (
									<div className="space-y-3">
										<div className="flex items-start gap-3 bg-emerald-50 border border-emerald-200 rounded-xl p-4">
											<Check className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
											<div className="text-sm text-emerald-800">
												<p className="font-bold">
													{resultado.importadas === 1
														? "Se importó 1 etiqueta"
														: `Se importaron ${resultado.importadas} etiquetas`}
												</p>
												{copiarAlumnos && resultado.importadas > 0 && (
													<p className="mt-0.5">
														{resultado.alumnos === 1
															? "Se asignaron a 1 alumno."
															: `Se asignaron a ${resultado.alumnos} alumnos.`}{" "}
														Si alguno ya no corresponde, sacáselas desde Usuarios.
													</p>
												)}
											</div>
										</div>
										{resultado.yaExistian.length > 0 && (
											<p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
												Ya existían en {cicloDestino} y no se tocaron:{" "}
												{resultado.yaExistian.join(", ")}.
											</p>
										)}
									</div>
								) : errorCarga ? (
									<p className="text-sm text-red-600">{errorCarga}</p>
								) : !origen ? (
									<div className="flex justify-center py-10">
										<Loader2 className="w-7 h-7 animate-spin text-[#252d62]" />
									</div>
								) : origen.length === 0 ? (
									<p className="text-sm text-gray-500 text-center py-8">
										No hay etiquetas en {cicloOrigen}.
									</p>
								) : (
									<>
										<div className="flex items-center justify-between">
											<p className="text-xs text-gray-500">
												{seleccion.size} de {disponibles.length} seleccionadas
											</p>
											{disponibles.length > 0 && (
												<button
													onClick={alternarTodas}
													disabled={importando}
													className="text-xs font-bold text-[#252d62] hover:underline"
												>
													{todasMarcadas ? "Quitar todas" : "Marcar todas"}
												</button>
											)}
										</div>

										<ul className="space-y-2">
											{origen.map((e) => {
												const importada = yaImportada(e);
												const marcada = seleccion.has(e.id);
												return (
													<li key={e.id}>
														<label
															className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
																importada
																	? "bg-gray-50 border-gray-100 opacity-60 cursor-not-allowed"
																	: marcada
																		? "bg-indigo-50/60 border-[#252d62]/30 cursor-pointer"
																		: "bg-white border-gray-200 cursor-pointer hover:border-gray-300"
															}`}
														>
															<input
																type="checkbox"
																checked={!importada && marcada}
																disabled={importada || importando}
																onChange={() => alternar(e.id)}
																className="w-4 h-4 rounded accent-[#252d62] shrink-0"
															/>
															<span
																className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${COLORES_BADGE[e.color] ?? COLORES_BADGE.gray}`}
															>
																<Tag className="w-3.5 h-3.5" />
															</span>
															<span className="min-w-0 flex-1">
																<span className="block text-sm font-bold text-gray-900 truncate">
																	{e.nombre}
																	{!e.activa && (
																		<span className="ml-2 text-[10px] font-bold text-gray-500 uppercase">
																			Inactiva
																		</span>
																	)}
																</span>
																<span className="block text-xs text-gray-500">
																	{importada
																		? `Ya está en ${cicloDestino}`
																		: textoDescuentos(e)}
																</span>
															</span>
														</label>
													</li>
												);
											})}
										</ul>

										<label className="flex items-start gap-3 bg-gray-50 border border-gray-200 rounded-xl p-3 cursor-pointer select-none">
											<input
												type="checkbox"
												checked={copiarAlumnos}
												onChange={(ev) => setCopiarAlumnos(ev.target.checked)}
												disabled={importando}
												className="w-4 h-4 mt-0.5 rounded accent-[#252d62] shrink-0"
											/>
											<span>
												<span className="flex items-center gap-1.5 text-sm font-bold text-gray-800">
													<Users className="w-4 h-4 text-[#252d62]" />
													Copiar también los alumnos que la tienen
												</span>
												<span className="block text-xs text-gray-500 mt-0.5">
													Los alumnos con la etiqueta en {cicloOrigen} la van a tener
													también en {cicloDestino}. Sus etiquetas de {cicloOrigen}{" "}
													no cambian.
												</span>
											</span>
										</label>

										{error && <p className="text-sm text-red-600">{error}</p>}
									</>
								)}
							</div>

							{/* Footer */}
							<div className="px-6 py-4 border-t border-gray-100 bg-gray-50/50 flex justify-end gap-3 shrink-0">
								{resultado ? (
									<Button
										onClick={cerrar}
										className="bg-[#252d62] hover:bg-[#1a2046] text-white font-bold"
									>
										Listo
									</Button>
								) : (
									<>
										<Button variant="outline" onClick={cerrar} disabled={importando}>
											Cancelar
										</Button>
										<Button
											onClick={importar}
											disabled={importando || seleccion.size === 0 || !origen}
											className="bg-[#252d62] hover:bg-[#1a2046] text-white font-bold flex items-center gap-2"
										>
											{importando && <Loader2 className="w-4 h-4 animate-spin" />}
											{importando && progreso
												? `Importando ${progreso.hechas} de ${progreso.total}…`
												: "Importar seleccionadas"}
										</Button>
									</>
								)}
							</div>
						</motion.div>
					</div>
				</>
			)}
		</AnimatePresence>
	);
}
