"use client";

/**
 * Datos bancarios (alias y CBU/CVU) de cada persona del personal, para pagarle: salen
 * en la planilla de pagos de Recibos. Solo director (PersonalLiquidacion).
 * Los de los recibos manuales se cargan en cada recibo.
 */
import React, { useMemo, useState } from "react";
import { AlertCircle, Briefcase, Landmark, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	SIN_DATOS_BANCARIOS,
	datosBancariosDesde,
	mismosDatosBancarios,
	problemaAlias,
	problemaCbu,
} from "@/lib/asistencia/datosBancarios";
import { iniciales } from "@/lib/asistencia/fechas";
import type { RepositorioCarga } from "@/lib/asistencia/repositorio";
import { nombreCompleto, type Persona } from "@/lib/asistencia/tipos";
import { Vacio, mensajeDeError, type Notificar } from "./ui";

interface Borrador {
	alias: string;
	cbu: string;
}

const rolDe = (p: Persona) =>
	p.rol === "profesora"
		? "Profesora"
		: p.tambienProfesora
			? "Secretaria y profesora"
			: "Secretaria";

const claseInput = (invalido: boolean) =>
	`w-full px-3 py-2 bg-white border rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 ${
		invalido
			? "border-red-300 focus:ring-red-200"
			: "border-gray-200 focus:ring-[#252d62]/20 focus:border-[#252d62]"
	}`;

export default function TabDatosBancarios({
	personal,
	repo,
	notificar,
}: {
	personal: Persona[];
	repo: RepositorioCarga;
	notificar: Notificar;
}) {
	// Lo que Juan va escribiendo, por id. Si no hay entrada, se muestra lo guardado.
	const [borrador, setBorrador] = useState<Record<string, Borrador>>({});
	const [guardando, setGuardando] = useState(false);
	const [errorGuardar, setErrorGuardar] = useState<string | null>(null);

	// Activas primero; las inactivas al final, por si queda algo por pagarles
	const personas = useMemo(
		() =>
			[...personal].sort((a, b) =>
				a.activo === b.activo
					? nombreCompleto(a).localeCompare(nombreCompleto(b))
					: a.activo
						? -1
						: 1,
			),
		[personal],
	);

	const guardados = (p: Persona) => p.datosBancarios ?? SIN_DATOS_BANCARIOS;
	const valorDe = (p: Persona): Borrador =>
		borrador[p.id] ?? { alias: guardados(p).alias ?? "", cbu: guardados(p).cbu ?? "" };

	const cambiar = (p: Persona, campo: keyof Borrador, texto: string) =>
		setBorrador((b) => ({ ...b, [p.id]: { ...valorDe(p), [campo]: texto } }));

	const cambios = personas.flatMap((p) => {
		const b = borrador[p.id];
		if (!b) return [];
		const datos = datosBancariosDesde(b.alias, b.cbu);
		return mismosDatosBancarios(datos, guardados(p)) ? [] : [{ persona: p, datos, b }];
	});
	const invalidos = cambios.filter((c) => problemaAlias(c.b.alias) || problemaCbu(c.b.cbu));
	const sinDatos = personas.filter((p) => {
		const d = guardados(p);
		return p.activo && !d.alias && !d.cbu;
	}).length;

	const guardar = async () => {
		if (invalidos.length > 0) {
			setErrorGuardar("Revisá los datos marcados en rojo.");
			return;
		}
		setGuardando(true);
		setErrorGuardar(null);
		try {
			await repo.guardarDatosBancarios(
				cambios.map((c) => ({ personalId: c.persona.id, datos: c.datos })),
			);
			setBorrador({});
			notificar("Datos bancarios guardados.");
		} catch (e) {
			setErrorGuardar(mensajeDeError(e));
		} finally {
			setGuardando(false);
		}
	};

	return (
		<div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
			<div className="px-6 py-4 border-b border-gray-100 bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
				<div>
					<h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
						<Landmark className="w-5 h-5 text-[#252d62]" /> Datos bancarios del
						personal
					</h2>
					<p className="text-sm text-gray-500">
						Alias y CBU/CVU para pagarle a cada persona. Salen en la planilla de
						pagos de Recibos y solo los ves vos. Los de los recibos manuales se
						cargan en cada recibo.
					</p>
				</div>
				{sinDatos > 0 && (
					<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 self-start sm:self-auto shrink-0">
						{sinDatos} sin datos
					</span>
				)}
			</div>

			{personas.length === 0 ? (
				<Vacio
					icono={Briefcase}
					titulo="Todavía no hay personal cargado"
					texto="Agregalo en la tab “Carga de personal”."
				/>
			) : (
				<>
					<ul className="divide-y divide-gray-50">
						{personas.map((p) => {
							const valor = valorDe(p);
							const errAlias = problemaAlias(valor.alias);
							const errCbu = problemaCbu(valor.cbu);
							return (
								<li
									key={p.id}
									className={`px-6 py-4 flex flex-col lg:flex-row lg:items-start justify-between gap-3 ${
										p.activo ? "" : "opacity-60"
									}`}
								>
									<div className="flex items-center gap-3 min-w-0 lg:pt-1">
										<div className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center font-bold text-xs shrink-0">
											{iniciales(nombreCompleto(p))}
										</div>
										<div className="min-w-0">
											<p className="font-medium text-gray-900 truncate">
												{nombreCompleto(p)}
											</p>
											<p className="text-xs text-gray-400">
												{rolDe(p)}
												{p.activo ? "" : " · Inactiva"}
											</p>
										</div>
									</div>
									<div className="grid grid-cols-1 sm:grid-cols-[minmax(0,13rem)_minmax(0,16rem)] gap-2 lg:w-auto w-full">
										<div>
											<input
												type="text"
												value={valor.alias}
												onChange={(e) => cambiar(p, "alias", e.target.value)}
												placeholder="Alias"
												autoComplete="off"
												spellCheck={false}
												aria-label={`Alias de ${nombreCompleto(p)}`}
												aria-invalid={!!errAlias}
												className={claseInput(!!errAlias)}
											/>
											{errAlias && (
												<p className="text-[11px] text-red-600 mt-1">{errAlias}</p>
											)}
										</div>
										<div>
											<input
												type="text"
												inputMode="numeric"
												value={valor.cbu}
												onChange={(e) => cambiar(p, "cbu", e.target.value)}
												placeholder="CBU o CVU (22 números)"
												autoComplete="off"
												aria-label={`CBU o CVU de ${nombreCompleto(p)}`}
												aria-invalid={!!errCbu}
												className={`${claseInput(!!errCbu)} font-mono`}
											/>
											{errCbu && (
												<p className="text-[11px] text-red-600 mt-1">{errCbu}</p>
											)}
										</div>
									</div>
								</li>
							);
						})}
					</ul>

					<div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<div className="text-sm min-h-5">
							{errorGuardar ? (
								<span className="text-red-700 flex items-center gap-1.5">
									<AlertCircle className="w-4 h-4 shrink-0" /> {errorGuardar}
								</span>
							) : cambios.length > 0 ? (
								<span className="text-gray-500">
									{cambios.length} cambio{cambios.length === 1 ? "" : "s"} sin
									guardar
								</span>
							) : null}
						</div>
						<Button
							onClick={guardar}
							disabled={cambios.length === 0 || guardando}
							className="bg-[#EE1120] hover:bg-[#c4000e] text-white font-bold py-5 px-6 rounded-xl flex items-center gap-2 shadow-md transition-all"
						>
							{guardando ? (
								<Loader2 className="w-5 h-5 animate-spin" />
							) : (
								<Save className="w-5 h-5" />
							)}
							Guardar datos
						</Button>
					</div>
				</>
			)}
		</div>
	);
}
