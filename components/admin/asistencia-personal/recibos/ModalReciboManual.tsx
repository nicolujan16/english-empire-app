"use client";

/**
 * Recibo manual (solo director): para alguien que no es secretaria ni profesora, como
 * la community manager o el servicio de limpieza. Todo se carga a mano, igual que en
 * "Editar recibo", más una categoría escrita a mano (no se imprime: sirve para
 * ordenarlos en "Otros"). Al guardar toma el próximo número; si se edita, lo conserva.
 * También lleva el alias y el CBU/CVU (opcionales, no se imprimen): van a la planilla de pagos.
 */
import React, { useState } from "react";
import { FilePlus2, FilePen } from "lucide-react";
import {
	datosBancariosDesde,
	problemaAlias,
	problemaCbu,
} from "@/lib/asistencia/datosBancarios";
import { nombrePeriodo } from "@/lib/asistencia/fechas";
import type { DatosReciboImpreso } from "@/lib/asistencia/reciboImpreso";
import type { DatosReciboManual, ReciboManual } from "@/lib/asistencia/tipos";
import { Campo, ModalFormulario, inputClase, mensajeDeError } from "../carga/ui";
import {
	CamposDatos,
	EditorRenglones,
	TotalRecibo,
	VistaPreviaRecibo,
	datosDelForm,
	formDesde,
	lineaVacia,
	problemaDelForm,
	type FormRecibo,
} from "./FormularioRecibo";

/** Sugerencias para la categoría, además de las que ya se usaron */
const CATEGORIAS_SUGERIDAS = ["Community Manager", "Servicio de limpieza"];

export default function ModalReciboManual({
	periodo,
	recibo,
	categoriasUsadas,
	hoy,
	onGuardar,
	onCerrar,
}: {
	periodo: string;
	/** El recibo a editar; sin él, se crea uno nuevo */
	recibo?: ReciboManual;
	categoriasUsadas: string[];
	hoy: string;
	onGuardar: (datos: DatosReciboManual) => Promise<void>;
	onCerrar: () => void;
}) {
	const [categoria, setCategoria] = useState(recibo?.categoria ?? "");
	const [form, setForm] = useState<FormRecibo>(() =>
		recibo
			? formDesde(recibo)
			: { nombreRecibo: "", dni: "", fechaEmision: hoy, lineas: [lineaVacia()] },
	);
	const [alias, setAlias] = useState(recibo?.datosBancarios.alias ?? "");
	const [cbu, setCbu] = useState(recibo?.datosBancarios.cbu ?? "");
	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const datos = datosDelForm(form);
	const vistaPrevia: DatosReciboImpreso = {
		...datos,
		numeroTexto: recibo?.numeroTexto ?? null,
		fechaEmision: form.fechaEmision || hoy,
		periodo,
	};
	const errAlias = problemaAlias(alias);
	const errCbu = problemaCbu(cbu);
	const problema = !categoria.trim()
		? "Escribí la categoría (ej.: Community Manager)."
		: (problemaDelForm(form) ?? errAlias ?? errCbu);

	const sugerencias = [
		...new Set([...categoriasUsadas, ...CATEGORIAS_SUGERIDAS].map((c) => c.trim()).filter(Boolean)),
	];

	const guardar = async () => {
		if (problema) {
			setError(problema);
			return;
		}
		setGuardando(true);
		setError(null);
		try {
			await onGuardar({
				...datos,
				categoria: categoria.trim(),
				datosBancarios: datosBancariosDesde(alias, cbu),
			});
			onCerrar();
		} catch (e) {
			setError(mensajeDeError(e));
		} finally {
			setGuardando(false);
		}
	};

	return (
		<ModalFormulario
			abierto
			onCerrar={onCerrar}
			titulo={recibo ? `Editar recibo · ${recibo.nombreRecibo}` : "Nuevo recibo manual"}
			subtitulo={`${nombrePeriodo(periodo)}${recibo?.numeroTexto ? ` · N° ${recibo.numeroTexto}` : " · el número se asigna al guardar"}`}
			icono={recibo ? FilePen : FilePlus2}
			error={error}
			guardando={guardando}
			onGuardar={guardar}
			textoGuardar={recibo ? "Guardar y generar recibo" : "Generar recibo"}
			ancho="sm:max-w-6xl"
		>
			<div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_auto] gap-6">
				{/* ── Formulario ── */}
				<div className="space-y-5 min-w-0">
					<Campo
						label="Categoría"
						hint="Para encontrarlo en “Otros”. No se imprime en el recibo."
					>
						<input
							value={categoria}
							onChange={(e) => setCategoria(e.target.value)}
							list="categorias-recibo-manual"
							placeholder="Ej.: Community Manager, Servicio de limpieza"
							className={inputClase}
							autoFocus={!recibo}
						/>
						<datalist id="categorias-recibo-manual">
							{sugerencias.map((c) => (
								<option key={c} value={c} />
							))}
						</datalist>
					</Campo>

					<CamposDatos form={form} setForm={setForm} />

					<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<Campo label="Alias (opcional)" hint="Para pagarle. No se imprime en el recibo.">
							<input
								value={alias}
								onChange={(e) => setAlias(e.target.value)}
								placeholder="Ej.: limpieza.sur"
								autoComplete="off"
								spellCheck={false}
								aria-invalid={!!errAlias}
								className={inputClase}
							/>
							{errAlias && <p className="text-xs text-red-600">{errAlias}</p>}
						</Campo>
						<Campo label="CBU o CVU (opcional)" hint="Sale en la planilla de pagos.">
							<input
								value={cbu}
								onChange={(e) => setCbu(e.target.value)}
								inputMode="numeric"
								placeholder="22 números"
								autoComplete="off"
								aria-invalid={!!errCbu}
								className={`${inputClase} font-mono`}
							/>
							{errCbu && <p className="text-xs text-red-600">{errCbu}</p>}
						</Campo>
					</div>

					<EditorRenglones form={form} setForm={setForm} />

					<TotalRecibo total={datos.total} />

					<p className="text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-4 py-3">
						{recibo
							? "Al guardar se vuelve a generar el recibo con estos datos. El número no cambia."
							: "Al generarlo toma el próximo número de recibo. Después lo podés editar (conserva el número), pero no se puede borrar."}
					</p>
				</div>

				{/* ── Vista previa ── */}
				<VistaPreviaRecibo datos={vistaPrevia} />
			</div>
		</ModalFormulario>
	);
}
