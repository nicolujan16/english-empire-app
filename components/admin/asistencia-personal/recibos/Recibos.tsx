"use client";

/**
 * Recibos del mes: vista previa de todos y generación de a una persona.
 * El mes viene de la URL (/recibos?periodo=YYYY-MM).
 * Se ven como tarjetas o como planilla de pagos (tabla para ir pagando, que se imprime).
 * Los recibos en $0 (alguien que no tuvo nada que cobrar en el mes) se ocultan salvo
 * que se pida verlos.
 */
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRutasAsistencia } from "@/lib/asistencia/rutas";
import { periodoDesde, useConfiguracion } from "@/lib/asistencia/useConfiguracion";
import { motion } from "framer-motion";
import {
	AlertCircle,
	AlertTriangle,
	ArrowLeft,
	ChevronLeft,
	ChevronRight,
	DollarSign,
	Eye,
	EyeOff,
	FileCheck2,
	FilePlus2,
	LayoutGrid,
	Loader2,
	Printer,
	RotateCw,
	Sheet,
	Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import AvisoPreciosFaltantes from "@/components/admin/asistencia-personal/AvisoPreciosFaltantes";
import { Segmentado, Vacio, mensajeDeError } from "@/components/admin/asistencia-personal/carga/ui";
import { contarARevisar } from "@/lib/asistencia/calendario";
import { formatPesos } from "@/lib/asistencia/dinero";
import { fechaAR, nombrePeriodo, sumarMeses } from "@/lib/asistencia/fechas";
import {
	estadoRecibo,
	preciosFaltantes,
	type Liquidacion,
} from "@/lib/asistencia/liquidacion";
import {
	armarPlanilla,
	reciboEnCero,
	reciboManualEnCero,
} from "@/lib/asistencia/planillaPagos";
import {
	impresoDesdeLiquidacion,
	impresoDesdeRecibo,
	impresoDesdeReciboManual,
} from "@/lib/asistencia/reciboImpreso";
import {
	generarRecibo,
	guardarImagenRecibo,
	guardarImagenReciboManual,
	guardarReciboManual,
	leerImagenRecibo,
	suscribirRecibosManuales,
} from "@/lib/asistencia/repositorioCalendario";
import {
	periodoActual,
	periodoValido,
	useDatosDelMes,
} from "@/lib/asistencia/useDatosDelMes";
import {
	totalDelRecibo,
	type DatosReciboManual,
	type EdicionRecibo,
	type Recibo,
	type ReciboManual,
	type Rol,
} from "@/lib/asistencia/tipos";
import { ModalFormulario } from "@/components/admin/asistencia-personal/carga/ui";
import { capturarRecibo } from "./capturarRecibo";
import ModalDetalleRecibo, { type ImagenDetalle } from "./ModalDetalleRecibo";
import ModalCompartirRecibo from "./ModalCompartirRecibo";
import ModalEditarRecibo from "./ModalEditarRecibo";
import ModalReciboManual from "./ModalReciboManual";
import { PlanillaImpresa, TablaPlanilla } from "./PlanillaPagos";
import ProximoNumeroRecibo from "./ProximoNumeroRecibo";
import TarjetaRecibo from "./TarjetaRecibo";
import TarjetaReciboManual from "./TarjetaReciboManual";

function Kpi({
	label,
	value,
	hint,
	icono: Icono,
	iconBox,
	valueClass = "text-[#252d62]",
}: {
	label: string;
	value: string | number;
	hint: string;
	icono: React.ComponentType<{ className?: string }>;
	iconBox: string;
	valueClass?: string;
}) {
	return (
		<div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
			<div className="flex items-center justify-between mb-3">
				<p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
					{label}
				</p>
				<div className={`p-2 rounded-lg ${iconBox}`}>
					<Icono className="w-4 h-4" />
				</div>
			</div>
			<p className={`text-2xl font-bold ${valueClass}`}>{value}</p>
			<p className="text-xs text-gray-400 mt-1">{hint}</p>
		</div>
	);
}

export default function Recibos() {
	const router = useRouter();
	const rutasAsistencia = useRutasAsistencia();
	const searchParams = useSearchParams();
	const { fechaInicio, periodoMinimo } = useConfiguracion();
	// Los recibos arrancan en el mes de inicio del registro: nunca antes
	const periodo = periodoDesde(
		periodoValido(searchParams.get("periodo")) ?? periodoActual(),
		periodoMinimo,
	);
	const hoy = fechaAR(new Date());

	const {
		personal,
		datos,
		liquidaciones,
		recibos,
		cargando,
		error,
		errorPendientes,
	} = useDatosDelMes(periodo, { esDirector: true, fechaInicio }); // la página solo la abre el director

	// Recibos manuales del mes (otras personas: community manager, limpieza...)
	const [manualesDe, setManualesDe] = useState<{
		periodo: string;
		lista: ReciboManual[];
	} | null>(null);
	const [errorManuales, setErrorManuales] = useState<string | null>(null);
	useEffect(() => {
		setErrorManuales(null);
		return suscribirRecibosManuales(
			periodo,
			(lista) => setManualesDe({ periodo, lista }),
			(e) => setErrorManuales(mensajeDeError(e)),
		);
	}, [periodo]);
	// Mientras llegan los del mes nuevo no se muestran los del anterior
	const manuales = useMemo(
		() => (manualesDe?.periodo === periodo ? manualesDe.lista : []),
		[manualesDe, periodo],
	);
	/** El recibo manual que se está cargando: "nuevo" o uno para editar */
	const [manualAbierto, setManualAbierto] = useState<ReciboManual | "nuevo" | null>(null);
	const [detalleManual, setDetalleManual] = useState<ReciboManual | null>(null);

	const [compartiendo, setCompartiendo] = useState<React.ComponentProps<
		typeof ModalCompartirRecibo
	> | null>(null);

	const [filtro, setFiltro] = useState<"todos" | Rol | "otros">("todos");
	const [vista, setVista] = useState<"tarjetas" | "planilla">("tarjetas");
	// Los recibos en $0 se ocultan: Juan los ve solo si los pide
	const [verEnCero, setVerEnCero] = useState(false);
	const [generando, setGenerando] = useState<Set<string>>(new Set());
	const [errores, setErrores] = useState<Record<string, string>>({});
	const [detalle, setDetalle] = useState<Liquidacion | null>(null);
	const [editando, setEditando] = useState<Liquidacion | null>(null);
	// "Volver a generar" un recibo editado a mano pisa los cambios: se confirma antes
	const [confirmarRegenerar, setConfirmarRegenerar] = useState<Liquidacion | null>(null);

	const personaDe = (id: string) => personal?.find((p) => p.id === id);

	const cambiarPeriodo = (nuevo: string) =>
		router.replace(rutasAsistencia.recibos(nuevo));

	const estados = useMemo(
		() =>
			new Map(
				liquidaciones.map((l) => [
					l.personalId,
					estadoRecibo(l, recibos.get(l.personalId)),
				]),
			),
		[liquidaciones, recibos],
	);

	// Lo que se muestra: sin los recibos en $0, salvo que Juan pida verlos
	const liquidacionesMostradas = useMemo(
		() =>
			verEnCero
				? liquidaciones
				: liquidaciones.filter((l) => !reciboEnCero(l, recibos.get(l.personalId))),
		[liquidaciones, recibos, verEnCero],
	);
	const manualesMostrados = useMemo(
		() => (verEnCero ? manuales : manuales.filter((r) => !reciboManualEnCero(r))),
		[manuales, verEnCero],
	);

	const totales = useMemo(() => {
		const lista = liquidacionesMostradas.map(
			(l) => estados.get(l.personalId) ?? "sin_generar",
		);
		return {
			// Si un recibo fue editado a mano, cuenta lo que dice el recibo
			aPagar:
				liquidacionesMostradas.reduce((acc, l) => {
					const r = recibos.get(l.personalId);
					return acc + (r?.edicion ? totalDelRecibo(r) : l.totalAPagar);
				}, 0) + manualesMostrados.reduce((acc, r) => acc + r.total, 0),
			// Los manuales siempre están generados
			generados: lista.filter((e) => e === "generado").length + manualesMostrados.length,
			desactualizados: lista.filter((e) => e === "desactualizado").length,
			sinGenerar: lista.filter((e) => e === "sin_generar").length,
			recibos: liquidacionesMostradas.length + manualesMostrados.length,
		};
	}, [liquidacionesMostradas, estados, recibos, manualesMostrados]);

	const revision = datos ? contarARevisar(datos, hoy) : null;
	const faltantes = useMemo(
		() => preciosFaltantes(liquidaciones),
		[liquidaciones],
	);

	const delFiltro = (rol: Rol | "otros") => filtro === "todos" || filtro === rol;
	const visibles = useMemo(
		() => liquidacionesMostradas.filter((l) => filtro === "todos" || l.rol === filtro),
		[liquidacionesMostradas, filtro],
	);
	const manualesVisibles = useMemo(
		() => (filtro === "todos" || filtro === "otros" ? manualesMostrados : []),
		[manualesMostrados, filtro],
	);
	const cantidadVisibles = visibles.length + manualesVisibles.length;
	// Los recibos en $0 del filtro elegido (para el botón que los muestra u oculta)
	const enCeroDelFiltro =
		liquidaciones.filter(
			(l) => delFiltro(l.rol) && reciboEnCero(l, recibos.get(l.personalId)),
		).length + (delFiltro("otros") ? manuales.filter(reciboManualEnCero).length : 0);
	const categoriasUsadas = [...new Set(manuales.map((r) => r.categoria))];

	// La planilla de pagos: lo mismo que las tarjetas visibles, en una tabla
	const planilla = useMemo(
		() =>
			armarPlanilla({
				liquidaciones: visibles,
				recibos,
				estados,
				manuales: manualesVisibles,
				personal: personal ?? [],
			}),
		[visibles, recibos, estados, manualesVisibles, personal],
	);
	const totalVisibles = planilla.total;
	const alcancePlanilla =
		filtro === "todos"
			? null
			: filtro === "secretaria"
				? "Solo secretarias"
				: filtro === "profesora"
					? "Solo profesoras"
					: "Solo otros";

	/** Corre una acción sobre el recibo de una persona, con su spinner y su error */
	const conEstado = async (personalId: string, accion: () => Promise<void>) => {
		setGenerando((g) => new Set(g).add(personalId));
		setErrores((x) => {
			const resto = { ...x };
			delete resto[personalId];
			return resto;
		});
		try {
			await accion();
		} catch (e) {
			setErrores((x) => ({ ...x, [personalId]: mensajeDeError(e) }));
		} finally {
			setGenerando((g) => {
				const n = new Set(g);
				n.delete(personalId);
				return n;
			});
		}
	};

	const guardarImagen = async (recibo: Recibo) => {
		const imagen = await capturarRecibo(impresoDesdeRecibo(recibo));
		await guardarImagenRecibo(recibo, imagen);
	};

	// 1) guarda los datos con su número  2) dibuja el recibo y guarda la imagen
	const generarAhora = (l: Liquidacion) =>
		conEstado(l.personalId, async () => {
			const recibo = await generarRecibo(periodo, l, personaDe(l.personalId));
			await guardarImagen(recibo);
		});

	const generar = (l: Liquidacion) => {
		if (recibos.get(l.personalId)?.edicion) setConfirmarRegenerar(l);
		else generarAhora(l);
	};

	/** Genera el recibo con lo que editó el director (los errores los muestra el editor) */
	const guardarEdicion = async (
		l: Liquidacion,
		edicion: Omit<EdicionRecibo, "editadoEn">,
	) => {
		const recibo = await generarRecibo(periodo, l, personaDe(l.personalId), edicion);
		await guardarImagen(recibo);
	};

	const reintentarImagen = (recibo: Recibo) =>
		conEstado(recibo.personalId, () => guardarImagen(recibo));

	const guardarImagenManual = async (recibo: ReciboManual) => {
		const imagen = await capturarRecibo(impresoDesdeReciboManual(recibo));
		await guardarImagenReciboManual(recibo, imagen);
	};

	/**
	 * Guarda un recibo manual (nuevo o editado) y después su imagen. Si falla solo la
	 * imagen, el error queda en la tarjeta y se reintenta desde ahí: el modal no debe
	 * reintentar, porque crearía otro recibo con otro número.
	 */
	const guardarManual = async (datos: DatosReciboManual, existente: ReciboManual | null) => {
		const recibo = await guardarReciboManual(periodo, datos, existente?.id ?? null);
		void conEstado(recibo.id, () => guardarImagenManual(recibo));
	};

	const cerrarCompartir = () => setCompartiendo(null);

	/** Recibo de secretaria o profesora: email y teléfono de su ficha de personal */
	const compartir = (recibo: Recibo) => {
		const persona = personaDe(recibo.personalId);
		setCompartiendo({
			reciboId: recibo.id,
			numeroTexto: recibo.numeroTexto ?? "",
			nombreRecibo: recibo.edicion?.nombreRecibo ?? (recibo.nombreRecibo || recibo.nombre),
			periodo: recibo.periodo,
			emailInicial: recibo.enviadoA ?? recibo.email ?? persona?.email ?? "",
			telefonoInicial: persona?.telefono ?? "",
			enviadoA: recibo.enviadoA,
			enviadoEn: recibo.enviadoEn,
			onCerrar: cerrarCompartir,
		});
	};

	/** Recibo manual: el email al que se mandó este u otro recibo de la misma persona */
	const compartirManual = (r: ReciboManual) =>
		setCompartiendo({
			reciboId: r.id,
			numeroTexto: r.numeroTexto ?? "",
			nombreRecibo: r.nombreRecibo,
			periodo: r.periodo,
			emailInicial:
				r.enviadoA ??
				manuales.find((m) => m.nombreRecibo === r.nombreRecibo && m.enviadoA)?.enviadoA ??
				"",
			telefonoInicial: "",
			enviadoA: r.enviadoA,
			enviadoEn: r.enviadoEn,
			onCerrar: cerrarCompartir,
		});

	const cargarDetalleManual = async (r: ReciboManual): Promise<ImagenDetalle> => {
		if (r.imagenVersion === r.version) {
			const guardada = await leerImagenRecibo(r.id);
			if (guardada) return { imagen: guardada.imagen, guardada: true };
		}
		return {
			imagen: await capturarRecibo(impresoDesdeReciboManual(r)),
			guardada: true, // los datos y el número ya están guardados
			aviso: "Falta guardar la imagen de este recibo: esto se armó con los datos guardados. Tocá “Guardar imagen” en la tarjeta.",
		};
	};

	/** Imagen guardada si está al día; si no, vista previa armada en el momento */
	const cargarDetalle = async (l: Liquidacion): Promise<ImagenDetalle> => {
		const recibo = recibos.get(l.personalId);
		const estado = estados.get(l.personalId);
		if (recibo && recibo.imagenVersion === recibo.version) {
			const guardada = await leerImagenRecibo(recibo.id);
			if (guardada)
				return {
					imagen: guardada.imagen,
					guardada: true,
					aviso:
						estado === "desactualizado"
							? "Este es el recibo guardado. El registro cambió después de generarlo: volvé a generarlo para que tenga los datos actuales."
							: undefined,
				};
		}
		return {
			imagen: await capturarRecibo(
				// Si está editado a mano (y falta la imagen), la vista previa es la edición
				recibo?.edicion
					? impresoDesdeRecibo(recibo)
					: impresoDesdeLiquidacion(l, personaDe(l.personalId), periodo, hoy),
			),
			guardada: false,
		};
	};

	const sePuedeImprimir = !cargando && !error && cantidadVisibles > 0;

	return (
		<>
			<div className="p-6 space-y-6 max-w-7xl mx-auto print:hidden">
				{/* Encabezado */}
				<motion.div
					initial={{ opacity: 0, x: 20 }}
					animate={{ opacity: 1, x: 0 }}
					className="flex flex-col md:flex-row md:items-center justify-between gap-4"
				>
					<div className="flex items-center gap-3">
						<div className="bg-[#252d62] p-2.5 rounded-lg">
							<FileCheck2 className="w-5 h-5 text-white" />
						</div>
						<div>
							<h1 className="text-2xl font-bold text-[#252d62]">Recibos</h1>
							<p className="text-sm text-gray-500">
								Revisá la vista previa, generá el recibo de cada persona y usá la
								planilla para pagar
							</p>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
						<Button
							onClick={() => setManualAbierto("nuevo")}
							className="bg-[#252d62] hover:bg-[#1a2046] text-white font-bold rounded-xl"
							title="Recibo para alguien que no es secretaria ni profesora (community manager, limpieza...)"
						>
							<FilePlus2 className="w-4 h-4 mr-1" /> Nuevo recibo manual
						</Button>
						<Button
							asChild
							variant="ghost"
							className="font-bold text-gray-500 hover:bg-gray-100 rounded-xl"
						>
							<Link href={rutasAsistencia.calendario(periodo)}>
								<ArrowLeft className="w-4 h-4 mr-1" /> Calendario
							</Link>
						</Button>
						<Button
							variant="outline"
							size="icon"
							onClick={() => cambiarPeriodo(sumarMeses(periodo, -1))}
							disabled={periodo <= periodoMinimo}
							title={
								periodo <= periodoMinimo
									? "Los recibos empiezan este mes"
									: undefined
							}
							className="border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl"
							aria-label="Mes anterior"
						>
							<ChevronLeft className="w-4 h-4" />
						</Button>
						<div className="min-w-[170px] text-center bg-white border border-gray-200 rounded-xl px-4 py-2 shadow-sm">
							<p className="text-sm font-bold text-[#252d62]">
								{nombrePeriodo(periodo)}
							</p>
						</div>
						<Button
							variant="outline"
							size="icon"
							onClick={() => cambiarPeriodo(sumarMeses(periodo, 1))}
							className="border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl"
							aria-label="Mes siguiente"
						>
							<ChevronRight className="w-4 h-4" />
						</Button>
					</div>
				</motion.div>

				{/* Avisos */}
				{error && (
					<div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2">
						<AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
						<div>
							<p className="text-sm font-bold text-red-800">
								No se pudieron cargar los datos del mes
							</p>
							<p className="text-xs text-red-700">{error}</p>
						</div>
					</div>
				)}
				{revision && revision.total > 0 && (
					<div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2">
						<AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
						<div className="space-y-1">
							<p className="text-sm font-bold text-amber-800">
								Hay {revision.total} registro{revision.total === 1 ? "" : "s"} para
								revisar en el calendario
							</p>
							<ul className="text-xs text-amber-700 list-disc pl-4 space-y-0.5">
								{revision.incompletas > 0 && (
									<li>
										{revision.incompletas} jornada
										{revision.incompletas === 1 ? "" : "s"} sin salida:{" "}
										<strong>no suman horas</strong> hasta que se completen.
									</li>
								)}
								{revision.sinRegistro > 0 && (
									<li>
										{revision.sinRegistro} clase
										{revision.sinRegistro === 1 ? "" : "s"} sin registro: no se
										cobran.
									</li>
								)}
								{revision.pendientes > 0 && (
									<li>
										{revision.pendientes} fichada
										{revision.pendientes === 1 ? "" : "s"} sin resolver.
									</li>
								)}
							</ul>
							<Link
								href={rutasAsistencia.calendario(periodo)}
								className="inline-block text-xs font-bold text-amber-800 underline hover:text-amber-900"
							>
								Revisar en el calendario
							</Link>
						</div>
					</div>
				)}
				{errorManuales && !error && (
					<div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2">
						<AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
						<p className="text-xs text-red-700">
							No se pudieron cargar los recibos manuales. {errorManuales}
						</p>
					</div>
				)}
				{errorPendientes && !error && (
					<div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2">
						<AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
						<p className="text-xs text-amber-700">
							No se pudieron cargar las fichadas para revisar. {errorPendientes}
						</p>
					</div>
				)}
				<AvisoPreciosFaltantes faltantes={faltantes} />

				{cargando ? (
					<div className="flex items-center justify-center h-96">
						<Loader2 className="w-10 h-10 animate-spin text-[#252d62]" />
					</div>
				) : (
					!error && (
						<>
							{/* KPIs */}
							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
								<Kpi
									label="Total a pagar"
									value={formatPesos(totales.aPagar)}
									hint={`${totales.recibos} recibo${totales.recibos === 1 ? "" : "s"}`}
									icono={DollarSign}
									iconBox="bg-[#252d62]/10 text-[#252d62]"
								/>
								<Kpi
									label="Generados"
									value={`${totales.generados} / ${totales.recibos}`}
									hint="Recibos al día"
									icono={FileCheck2}
									iconBox="bg-green-50 text-green-600"
									valueClass="text-gray-900"
								/>
								<Kpi
									label="Para regenerar"
									value={totales.desactualizados}
									hint="Cambió el registro después de generarlos"
									icono={RotateCw}
									iconBox={
										totales.desactualizados > 0
											? "bg-amber-50 text-amber-600"
											: "bg-gray-100 text-gray-400"
									}
									valueClass={
										totales.desactualizados > 0 ? "text-amber-700" : "text-gray-900"
									}
								/>
								<Kpi
									label="Sin generar"
									value={totales.sinGenerar}
									hint="Todavía no tienen recibo"
									icono={Users}
									iconBox="bg-blue-50 text-blue-600"
									valueClass="text-gray-900"
								/>
							</div>

							<ProximoNumeroRecibo />

							{/* Filtro y vista */}
							<div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
								<div className="flex flex-wrap items-center gap-2">
									<Segmentado
										opciones={
											[
												["todos", "Todos"],
												["secretaria", "Secretarias"],
												["profesora", "Profesoras"],
												["otros", "Otros"],
											] as const
										}
										valor={filtro}
										onChange={setFiltro}
									/>
									{(enCeroDelFiltro > 0 || verEnCero) && (
										<button
											type="button"
											onClick={() => setVerEnCero((v) => !v)}
											aria-pressed={verEnCero}
											className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm transition-colors ${
												verEnCero
													? "bg-[#252d62]/10 text-[#252d62] font-semibold"
													: "text-gray-500 hover:text-[#252d62] hover:bg-gray-50"
											}`}
											title="Recibos de personas que no tuvieron nada que cobrar este mes"
										>
											{verEnCero ? (
												<>
													<EyeOff className="w-4 h-4" /> Ocultar recibos en $0
												</>
											) : (
												<>
													<Eye className="w-4 h-4" /> Ver recibos en $0 ({enCeroDelFiltro})
												</>
											)}
										</button>
									)}
								</div>
								<div className="flex flex-wrap items-center gap-3 lg:justify-end">
									<p className="text-sm text-gray-500">
										{cantidadVisibles} recibo{cantidadVisibles === 1 ? "" : "s"} ·{" "}
										<span className="font-bold text-[#252d62]">
											{formatPesos(totalVisibles)}
										</span>
									</p>
									<div className="inline-flex items-center gap-1 bg-gray-50 rounded-lg p-1">
										{(
											[
												["tarjetas", "Tarjetas", LayoutGrid],
												["planilla", "Planilla de pagos", Sheet],
											] as const
										).map(([v, label, Icono]) => (
											<button
												key={v}
												type="button"
												onClick={() => setVista(v)}
												aria-pressed={vista === v}
												className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm whitespace-nowrap transition-all ${
													vista === v
														? "bg-white shadow-sm text-[#252d62] font-semibold"
														: "text-gray-500 hover:text-gray-700"
												}`}
											>
												<Icono className="w-4 h-4" /> {label}
											</button>
										))}
									</div>
									<button
										type="button"
										onClick={() => window.print()}
										disabled={!sePuedeImprimir}
										title="Imprimir la planilla de pagos del mes (con el filtro elegido)"
										className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap bg-[#252d62] text-white hover:bg-[#1a2046] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
									>
										<Printer className="w-4 h-4" /> Imprimir planilla
									</button>
								</div>
							</div>

							{/* Vista previa */}
							{cantidadVisibles === 0 ? (
								<div className="bg-white rounded-xl border border-gray-100 shadow-sm">
									{enCeroDelFiltro > 0 && !verEnCero ? (
										<Vacio
											icono={Users}
											titulo="No hay recibos con monto para cobrar"
											texto={`${enCeroDelFiltro === 1 ? "Hay 1 recibo" : `Hay ${enCeroDelFiltro} recibos`} en $0: tocá “Ver recibos en $0” para verlos.`}
										/>
									) : filtro === "otros" ? (
										<Vacio
											icono={FilePlus2}
											titulo="No hay recibos manuales este mes"
											texto="Para alguien que no es secretaria ni profesora, usá “Nuevo recibo manual”."
										/>
									) : (
										<Vacio
											icono={Users}
											titulo="No hay recibos para este mes"
											texto="Aparecen las personas activas y las que tuvieron actividad en el mes."
										/>
									)}
								</div>
							) : vista === "planilla" ? (
								<TablaPlanilla
									planilla={planilla}
									rutaDatosBancarios={rutasAsistencia.carga("bancarios")}
								/>
							) : (
								<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
									{visibles.map((l, idx) => (
										<motion.div
											key={l.personalId}
											initial={{ opacity: 0, y: 10 }}
											animate={{ opacity: 1, y: 0 }}
											transition={{ delay: Math.min(idx, 9) * 0.05 }}
										>
											<TarjetaRecibo
												periodo={periodo}
												liquidacion={l}
												recibo={recibos.get(l.personalId)}
												estado={estados.get(l.personalId) ?? "sin_generar"}
												generando={generando.has(l.personalId)}
												error={errores[l.personalId]}
												onGenerar={() => generar(l)}
												onGuardarImagen={() => {
													const r = recibos.get(l.personalId);
													if (r) reintentarImagen(r);
												}}
												onVerDetalle={() => setDetalle(l)}
												onEditar={() => setEditando(l)}
												onCompartir={() => {
													const r = recibos.get(l.personalId);
													if (r) compartir(r);
												}}
											/>
										</motion.div>
									))}
									{manualesVisibles.map((r, idx) => (
										<motion.div
											key={r.id}
											initial={{ opacity: 0, y: 10 }}
											animate={{ opacity: 1, y: 0 }}
											transition={{ delay: Math.min(visibles.length + idx, 9) * 0.05 }}
										>
											<TarjetaReciboManual
												recibo={r}
												generando={generando.has(r.id)}
												error={errores[r.id]}
												onGuardarImagen={() =>
													conEstado(r.id, () => guardarImagenManual(r))
												}
												onVerDetalle={() => setDetalleManual(r)}
												onEditar={() => setManualAbierto(r)}
												onCompartir={() => compartirManual(r)}
											/>
										</motion.div>
									))}
								</div>
							)}
						</>
					)
				)}
				{editando && (
					<ModalEditarRecibo
						key={editando.personalId}
						periodo={periodo}
						liquidacion={editando}
						persona={personaDe(editando.personalId)}
						recibo={recibos.get(editando.personalId)}
						hoy={hoy}
						onGuardar={(edicion) => guardarEdicion(editando, edicion)}
						onCerrar={() => setEditando(null)}
					/>
				)}

				{manualAbierto && (
					<ModalReciboManual
						key={manualAbierto === "nuevo" ? "nuevo" : manualAbierto.id}
						periodo={manualAbierto === "nuevo" ? periodo : manualAbierto.periodo}
						recibo={manualAbierto === "nuevo" ? undefined : manualAbierto}
						categoriasUsadas={categoriasUsadas}
						hoy={hoy}
						onGuardar={(datos) =>
							guardarManual(datos, manualAbierto === "nuevo" ? null : manualAbierto)
						}
						onCerrar={() => setManualAbierto(null)}
					/>
				)}
				{compartiendo && <ModalCompartirRecibo key={compartiendo.reciboId} {...compartiendo} />}
				{detalleManual && (
					<ModalDetalleRecibo
						key={`${detalleManual.id}-${detalleManual.version}`}
						titulo={`Recibo N° ${detalleManual.numeroTexto ?? "—"}`}
						subtitulo={`${detalleManual.nombreRecibo} · ${detalleManual.categoria} · ${nombrePeriodo(detalleManual.periodo)}`}
						nombreArchivo={`Recibo ${detalleManual.numeroTexto?.replace("/", "-") ?? detalleManual.periodo} - ${detalleManual.nombreRecibo}.jpg`}
						cargar={() => cargarDetalleManual(detalleManual)}
						onCerrar={() => setDetalleManual(null)}
					/>
				)}

				<ModalFormulario
					abierto={!!confirmarRegenerar}
					onCerrar={() => setConfirmarRegenerar(null)}
					titulo="¿Volver a generar el recibo?"
					subtitulo={confirmarRegenerar?.nombre}
					icono={RotateCw}
					variante="rojo"
					textoGuardar="Volver a generar"
					onGuardar={() => {
						const l = confirmarRegenerar;
						setConfirmarRegenerar(null);
						if (l) generarAhora(l);
					}}
				>
					<p className="text-sm text-gray-600">
						Este recibo fue <strong>editado a mano</strong>. Si lo volvés a generar,
						se arma de nuevo con lo calculado y <strong>se pierden los cambios</strong>.
						El número de recibo se mantiene.
					</p>
					<p className="text-sm text-gray-600">
						Si solo querés corregir algo, usá “Editar recibo”.
					</p>
				</ModalFormulario>

				{detalle && (
					<ModalDetalleRecibo
						key={`${detalle.personalId}-${recibos.get(detalle.personalId)?.version ?? 0}`}
						titulo={
							recibos.get(detalle.personalId)?.numeroTexto
								? `Recibo N° ${recibos.get(detalle.personalId)?.numeroTexto}`
								: "Vista previa del recibo"
						}
						subtitulo={`${detalle.nombre} · ${nombrePeriodo(periodo)}`}
						nombreArchivo={`Recibo ${
							recibos.get(detalle.personalId)?.numeroTexto?.replace("/", "-") ??
							"vista previa"
						} - ${detalle.nombre}.jpg`}
						cargar={() => cargarDetalle(detalle)}
						onCerrar={() => setDetalle(null)}
					/>
				)}
			</div>

			{/* Lo único que sale al imprimir */}
			{sePuedeImprimir && (
				<PlanillaImpresa planilla={planilla} periodo={periodo} alcance={alcancePlanilla} />
			)}
		</>
	);
}
