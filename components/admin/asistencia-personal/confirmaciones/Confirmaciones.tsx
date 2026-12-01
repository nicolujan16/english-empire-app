"use client";

/**
 * Confirmaciones (solo director): los pedidos de las secretarias para cargar, corregir
 * o anular jornadas y clases. Cada pedido muestra quién lo hizo, qué pide (con el antes
 * y el después) y el motivo. Aprobar aplica el cambio; rechazar no aplica nada y deja
 * un comentario opcional que la secretaria ve en Carga de datos → Registro.
 * Ver lib/asistencia/solicitudes.ts.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
	AlertCircle,
	AlertTriangle,
	Ban,
	Briefcase,
	CheckCircle2,
	Clock,
	GraduationCap,
	History,
	Hourglass,
	Inbox,
	Loader2,
	Repeat,
	ShieldCheck,
	ThumbsDown,
	ThumbsUp,
	UserRound,
} from "lucide-react";
import { useAdminAuth } from "@/context/AdminAuthContext";
import {
	Campo,
	ModalFormulario,
	Vacio,
	inputClase,
	mensajeDeError,
	type Notificar,
} from "@/components/admin/asistencia-personal/carga/ui";
import { fechaHoraCorta, fechaLarga } from "@/lib/asistencia/fechas";
import { repositorioFirestore } from "@/lib/asistencia/repositorio";
import {
	ETIQUETA_TIPO,
	ErrorConflicto,
	aprobarSolicitud,
	duracionPedida,
	rechazarSolicitud,
	suscribirPendientes,
	suscribirRecientes,
	textoHorario,
	usuarioActual,
	type DatosSolicitud,
	type EstadoSolicitud,
	type Solicitud,
} from "@/lib/asistencia/solicitudes";
import type { Curso, Persona } from "@/lib/asistencia/tipos";

interface Toast {
	id: number;
	mensaje: string;
	tipo: "ok" | "error";
}

const ESTADO: Record<EstadoSolicitud, { texto: string; clase: string; icono: typeof Hourglass }> = {
	Pendiente: { texto: "Pendiente", clase: "bg-amber-50 text-amber-700 border-amber-200", icono: Hourglass },
	Aprobada: { texto: "Aprobado", clase: "bg-green-50 text-green-700 border-green-200", icono: CheckCircle2 },
	Rechazada: { texto: "Rechazado", clase: "bg-red-50 text-red-700 border-red-200", icono: ThumbsDown },
	Cancelada: { texto: "Cancelado por quien lo pidió", clase: "bg-gray-100 text-gray-500 border-gray-200", icono: Ban },
};

const esDeJornada = (d: DatosSolicitud) => d.tipo.endsWith("_jornada");

/** Una fila "etiqueta: valor" del detalle */
function Dato({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="flex items-baseline justify-between gap-3 text-sm">
			<dt className="text-gray-500 shrink-0">{label}</dt>
			<dd className="font-medium text-gray-900 text-right">{children}</dd>
		</div>
	);
}

/** Antes → después, resaltando lo que cambia */
function Cambio({ antes, despues }: { antes: string; despues: string }) {
	if (antes === despues) return <span>{despues}</span>;
	return (
		<span>
			<span className="text-gray-400 line-through">{antes}</span>{" "}
			<span className="text-gray-400">→</span>{" "}
			<span className="text-[#252d62] font-bold bg-indigo-50 px-1 rounded">{despues}</span>
		</span>
	);
}

/** Lo que pide, con todo el detalle */
function DetallePedido({ s }: { s: Solicitud }) {
	const d = s.datos;
	const pidio = s.solicitadaPor.uid;
	const avisos: string[] = [];

	const cuerpo = (() => {
		switch (d.tipo) {
			case "crear_jornada":
				if (d.personaId === pidio) avisos.push("Es su propia jornada.");
				return (
					<>
						<Dato label="Secretaria">{d.personaNombre}</Dato>
						<Dato label="Entrada y salida">{textoHorario(d.entrada, d.salida)}</Dato>
						<Dato label="Suma">{duracionPedida(d.entrada, d.salida) ?? "—"}</Dato>
					</>
				);
			case "editar_jornada":
				if (d.personaId === pidio) avisos.push("Es su propia jornada.");
				return (
					<>
						<Dato label="Secretaria">{d.personaNombre}</Dato>
						<Dato label="Entrada">
							<Cambio antes={d.antes.entrada} despues={d.despues.entrada} />
						</Dato>
						<Dato label="Salida">
							<Cambio antes={d.antes.salida ?? "sin salida"} despues={d.despues.salida ?? "sin salida"} />
						</Dato>
						<Dato label="Suma">
							<Cambio
								antes={duracionPedida(d.antes.entrada, d.antes.salida) ?? "—"}
								despues={duracionPedida(d.despues.entrada, d.despues.salida) ?? "—"}
							/>
						</Dato>
					</>
				);
			case "anular_jornada":
				if (d.personaId === pidio) avisos.push("Es su propia jornada.");
				return (
					<>
						<Dato label="Secretaria">{d.personaNombre}</Dato>
						<Dato label="Jornada a anular">{textoHorario(d.antes.entrada, d.antes.salida)}</Dato>
						<Dato label="Deja de contar">{duracionPedida(d.antes.entrada, d.antes.salida) ?? "—"}</Dato>
					</>
				);
			case "crear_clase":
				if (d.profesoraId === pidio) avisos.push("Se carga a sí misma como quien dio la clase.");
				return (
					<>
						<Dato label="Curso">{d.cursoNombre}</Dato>
						<Dato label="Horario">
							{d.horaInicio}–{d.horaFin}
						</Dato>
						<Dato label="Titular de ese día">{d.titularNombres.join(", ") || "Sin profesora asignada"}</Dato>
						<Dato label="La dio">{d.profesoraNombre}</Dato>
					</>
				);
			case "editar_clase":
				if (d.despues.profesoraId === pidio && d.antes.profesoraId !== pidio)
					avisos.push("Se carga a sí misma como quien dio la clase.");
				return (
					<>
						<Dato label="Curso">{d.cursoNombre}</Dato>
						<Dato label="Horario">
							{d.horaInicio}–{d.horaFin}
						</Dato>
						<Dato label="Titular de ese día">{d.titularNombres.join(", ") || "Sin profesora asignada"}</Dato>
						<Dato label="La dio">
							<Cambio antes={d.antes.profesoraNombre} despues={d.despues.profesoraNombre} />
						</Dato>
						{d.antes.contarIgual !== d.despues.contarIgual && (
							<Dato label="Contar aunque sea día especial">
								<Cambio antes={d.antes.contarIgual ? "Sí" : "No"} despues={d.despues.contarIgual ? "Sí" : "No"} />
							</Dato>
						)}
					</>
				);
			case "anular_clase":
				return (
					<>
						<Dato label="Curso">{d.cursoNombre}</Dato>
						<Dato label="Horario">
							{d.horaInicio}–{d.horaFin}
						</Dato>
						<Dato label="Registrada como dada por">{d.profesoraNombre}</Dato>
						<Dato label="Pide">que quede anulada (no la dio nadie)</Dato>
					</>
				);
			case "anular_clase_en_su_turno":
				return (
					<>
						<Dato label="Curso">{d.cursoNombre}</Dato>
						<Dato label="Horario">
							{d.horaInicio}–{d.horaFin}
						</Dato>
						<Dato label="Contaba como dada por">{d.profesoraNombre} (estaba en su turno)</Dato>
						<Dato label="Pide">que quede anulada: no la dio</Dato>
					</>
				);
		}
	})();

	const reemplazo =
		(d.tipo === "crear_clase" || d.tipo === "editar_clase") && d.esReemplazo
			? `Queda como reemplazo: el valor de la clase se le descuenta a ${
					d.titularNombres.join(" y ") || "la titular"
				} y lo cobra ${d.tipo === "crear_clase" ? d.profesoraNombre : d.despues.profesoraNombre}.`
			: null;

	return (
		<div className="space-y-3">
			<dl className="space-y-1.5">
				<Dato label="Día">{fechaLarga(s.fecha)}</Dato>
				{cuerpo}
			</dl>
			{reemplazo && (
				<p className="text-xs text-indigo-800 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2 flex items-start gap-1.5">
					<Repeat className="w-3.5 h-3.5 shrink-0 mt-px" />
					{reemplazo}
				</p>
			)}
			{avisos.map((a) => (
				<p
					key={a}
					className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start gap-1.5"
				>
					<AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
					{a}
				</p>
			))}
		</div>
	);
}

function TarjetaPedido({
	s,
	onAprobar,
	onRechazar,
	ocupado,
	error,
}: {
	s: Solicitud;
	onAprobar?: () => void;
	onRechazar?: () => void;
	ocupado: boolean;
	error: string | null;
}) {
	const estado = ESTADO[s.estado];
	const IconoEstado = estado.icono;
	const IconoTipo = esDeJornada(s.datos) ? Briefcase : GraduationCap;
	return (
		<motion.div
			layout
			initial={{ opacity: 0, y: 10 }}
			animate={{ opacity: 1, y: 0 }}
			className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col"
		>
			{/* Quién y qué */}
			<div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50 flex items-start justify-between gap-3">
				<div className="flex items-center gap-3 min-w-0">
					<div className="w-10 h-10 rounded-xl bg-[#252d62] text-white flex items-center justify-center shrink-0">
						<IconoTipo className="w-5 h-5" />
					</div>
					<div className="min-w-0">
						<p className="font-bold text-gray-900">{ETIQUETA_TIPO[s.datos.tipo]}</p>
						<p className="text-xs text-gray-500 flex items-center gap-1 flex-wrap">
							<UserRound className="w-3 h-3" />
							Pedido por{" "}
							<strong className="text-gray-700">
								{s.solicitadaPor.nombre || s.solicitadaPor.email || "Sin nombre"}
							</strong>
							{s.solicitadaPor.email && s.solicitadaPor.nombre && (
								<span className="text-gray-400">({s.solicitadaPor.email})</span>
							)}
						</p>
						{s.creadaEn && (
							<p className="text-xs text-gray-400 flex items-center gap-1">
								<Clock className="w-3 h-3" /> {fechaHoraCorta(s.creadaEn)}
							</p>
						)}
					</div>
				</div>
				<span
					className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border shrink-0 ${estado.clase}`}
				>
					<IconoEstado className="w-3 h-3" /> {estado.texto}
				</span>
			</div>

			<div className="p-5 space-y-4 flex-1">
				<DetallePedido s={s} />

				<div>
					<p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
						Motivo
					</p>
					<p className="text-sm text-gray-800 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 whitespace-pre-wrap">
						{s.motivo}
					</p>
				</div>

				{s.estado !== "Pendiente" && (
					<p className="text-xs text-gray-500">
						{estado.texto}
						{s.resueltaPor?.nombre && ` por ${s.resueltaPor.nombre}`}
						{s.resueltaEn && ` el ${fechaHoraCorta(s.resueltaEn)}`}
						{s.comentario && (
							<span className="block mt-1 text-gray-700">Comentario: “{s.comentario}”</span>
						)}
					</p>
				)}

				{error && (
					<p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
						<AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
						{error}
					</p>
				)}
			</div>

			{s.estado === "Pendiente" && onAprobar && onRechazar && (
				<div className="px-5 py-3 border-t border-gray-100 flex gap-2">
					<button
						type="button"
						onClick={onRechazar}
						disabled={ocupado}
						className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold border border-gray-200 text-gray-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors disabled:opacity-50"
					>
						<ThumbsDown className="w-4 h-4" /> Rechazar
					</button>
					<button
						type="button"
						onClick={onAprobar}
						disabled={ocupado}
						className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold bg-[#252d62] text-white hover:bg-[#1a2046] transition-colors disabled:opacity-50"
					>
						{ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
						Aprobar
					</button>
				</div>
			)}
		</motion.div>
	);
}

export default function Confirmaciones() {
	const { adminData } = useAdminAuth();
	const [vista, setVista] = useState<"pendientes" | "resueltas">("pendientes");
	const [pendientes, setPendientes] = useState<Solicitud[] | null>(null);
	const [recientes, setRecientes] = useState<Solicitud[] | null>(null);
	const [personal, setPersonal] = useState<Persona[] | null>(null);
	const [cursos, setCursos] = useState<Curso[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [ocupadoId, setOcupadoId] = useState<string | null>(null);
	const [errores, setErrores] = useState<Record<string, string>>({});
	const [rechazando, setRechazando] = useState<Solicitud | null>(null);
	const [comentario, setComentario] = useState("");
	const [errorRechazo, setErrorRechazo] = useState<string | null>(null);
	const [toasts, setToasts] = useState<Toast[]>([]);
	const idToast = useRef(0);

	useEffect(() => {
		const onError = (e: Error) => setError(mensajeDeError(e));
		const unsubs = [
			suscribirPendientes(setPendientes, onError),
			repositorioFirestore.suscribirPersonal(setPersonal, onError),
			repositorioFirestore.suscribirCursos(setCursos, onError),
		];
		return () => unsubs.forEach((u) => u());
	}, []);
	// El historial se lee solo si se abre
	useEffect(() => {
		if (vista !== "resueltas") return;
		return suscribirRecientes(setRecientes, (e) => setError(mensajeDeError(e)));
	}, [vista]);

	const notificar: Notificar = useCallback((mensaje, tipo = "ok") => {
		const id = ++idToast.current;
		setToasts((t) => [...t, { id, mensaje, tipo }]);
		setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
	}, []);

	const yo = usuarioActual(adminData?.nombre);
	const resueltas = useMemo(
		() => (recientes ?? []).filter((s) => s.estado !== "Pendiente"),
		[recientes],
	);

	const aprobar = async (s: Solicitud) => {
		if (!personal || !cursos) return;
		setOcupadoId(s.id);
		setErrores((x) => {
			const resto = { ...x };
			delete resto[s.id];
			return resto;
		});
		try {
			await aprobarSolicitud(s, yo, { repo: repositorioFirestore, personal, cursos });
			notificar(`Aprobado: ${ETIQUETA_TIPO[s.datos.tipo].toLowerCase()} pedido por ${s.solicitadaPor.nombre}.`);
		} catch (e) {
			setErrores((x) => ({
				...x,
				[s.id]:
					e instanceof ErrorConflicto
						? `${e.message} No se aplicó nada: revisalo y rechazalo si ya no corresponde.`
						: mensajeDeError(e),
			}));
		} finally {
			setOcupadoId(null);
		}
	};

	const confirmarRechazo = async () => {
		if (!rechazando) return;
		setOcupadoId(rechazando.id);
		setErrorRechazo(null);
		try {
			await rechazarSolicitud(rechazando, yo, comentario);
			notificar(`Rechazado el pedido de ${rechazando.solicitadaPor.nombre}.`);
			setRechazando(null);
		} catch (e) {
			setErrorRechazo(mensajeDeError(e));
		} finally {
			setOcupadoId(null);
		}
	};

	const lista = vista === "pendientes" ? pendientes : recientes ? resueltas : null;

	return (
		<div className="p-6 space-y-6 max-w-7xl mx-auto">
			<motion.div
				initial={{ opacity: 0, x: -20 }}
				animate={{ opacity: 1, x: 0 }}
				className="flex items-center gap-3"
			>
				<div className="bg-[#252d62] p-2.5 rounded-lg">
					<ShieldCheck className="w-5 h-5 text-white" />
				</div>
				<div>
					<h1 className="text-2xl font-bold text-[#252d62]">Confirmaciones</h1>
					<p className="text-sm text-gray-500">
						Lo que cargaron o corrigieron a mano las secretarias. No cuenta hasta que lo
						apruebes.
					</p>
				</div>
			</motion.div>

			<div className="bg-white rounded-xl border border-gray-100 shadow-sm p-1.5 flex gap-1">
				{(
					[
						["pendientes", "Pendientes", Hourglass, pendientes?.length ?? null],
						["resueltas", "Resueltos", History, null],
					] as const
				).map(([id, label, Icono, cantidad]) => {
					const activa = vista === id;
					return (
						<button
							key={id}
							onClick={() => setVista(id)}
							className={`relative flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm transition-colors ${
								activa ? "text-white font-semibold" : "text-gray-500 hover:text-[#252d62] hover:bg-gray-50"
							}`}
						>
							{activa && (
								<motion.span
									layoutId="tab-confirmaciones"
									className="absolute inset-0 bg-[#252d62] rounded-lg shadow-sm"
									transition={{ type: "spring", duration: 0.35, bounce: 0.15 }}
								/>
							)}
							<Icono className="relative w-4 h-4" />
							<span className="relative">{label}</span>
							{cantidad !== null && cantidad > 0 && (
								<span
									className={`relative text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
										activa ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"
									}`}
								>
									{cantidad}
								</span>
							)}
						</button>
					);
				})}
			</div>

			{error && (
				<div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2">
					<AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
					<p className="text-sm text-red-700">No se pudieron cargar los pedidos: {error}</p>
				</div>
			)}

			{!lista ? (
				!error && (
					<div className="flex items-center justify-center h-64">
						<Loader2 className="w-10 h-10 animate-spin text-[#252d62]" />
					</div>
				)
			) : lista.length === 0 ? (
				<div className="bg-white rounded-xl border border-gray-100 shadow-sm">
					<Vacio
						icono={Inbox}
						titulo={vista === "pendientes" ? "No hay pedidos pendientes" : "Todavía no hay pedidos resueltos"}
						texto={
							vista === "pendientes"
								? "Cuando una secretaria cargue o corrija una asistencia a mano, aparece acá para que la confirmes."
								: "Acá quedan los pedidos que aprobaste o rechazaste, y los que cancelaron."
						}
					/>
				</div>
			) : (
				<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
					{lista.map((s) => (
						<TarjetaPedido
							key={s.id}
							s={s}
							ocupado={ocupadoId === s.id || !personal || !cursos}
							error={errores[s.id] ?? null}
							onAprobar={() => aprobar(s)}
							onRechazar={() => {
								setComentario("");
								setErrorRechazo(null);
								setRechazando(s);
							}}
						/>
					))}
				</div>
			)}

			{/* Rechazar, con comentario opcional */}
			<ModalFormulario
				abierto={rechazando !== null}
				onCerrar={() => setRechazando(null)}
				titulo="Rechazar pedido"
				subtitulo={
					rechazando
						? `${ETIQUETA_TIPO[rechazando.datos.tipo]} · pedido por ${rechazando.solicitadaPor.nombre}`
						: ""
				}
				icono={ThumbsDown}
				error={errorRechazo}
				guardando={ocupadoId !== null && ocupadoId === rechazando?.id}
				onGuardar={confirmarRechazo}
				textoGuardar="Rechazar"
				variante="rojo"
			>
				<p className="text-sm text-gray-600">
					No se aplica nada. La secretaria ve el rechazo, con tu comentario, en Carga de datos →
					Registro.
				</p>
				<Campo label="Comentario" hint="Opcional">
					<textarea
						value={comentario}
						onChange={(e) => setComentario(e.target.value)}
						rows={3}
						placeholder="Ej.: ese día no viniste, revisá con el llavero"
						className={`${inputClase} resize-none`}
						autoFocus
					/>
				</Campo>
			</ModalFormulario>

			{/* Toasts */}
			<div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-[calc(100vw-2rem)]">
				<AnimatePresence>
					{toasts.map((t) => (
						<motion.div
							key={t.id}
							initial={{ opacity: 0, y: 10, scale: 0.95 }}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							exit={{ opacity: 0, y: 10, scale: 0.95 }}
							transition={{ duration: 0.15 }}
							className={`flex items-center gap-2 px-4 py-3 rounded-xl shadow-xl text-sm font-medium border ${
								t.tipo === "ok"
									? "bg-white text-gray-800 border-gray-100"
									: "bg-red-50 text-red-700 border-red-200"
							}`}
						>
							{t.tipo === "ok" ? (
								<CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
							) : (
								<AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
							)}
							{t.mensaje}
						</motion.div>
					))}
				</AnimatePresence>
			</div>
		</div>
	);
}
