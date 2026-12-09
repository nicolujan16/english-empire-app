"use client";

/**
 * Editar un recibo a mano (solo director).
 *
 * Arranca con lo que se imprimiría hoy: la edición anterior si la hay, o lo calculado.
 * Se puede cambiar todo lo que se imprime (nombre, DNI, fecha, renglones) salvo el
 * número, que es correlativo. El total es la suma de los renglones y el monto en
 * letras sale solo. Al guardar se genera el recibo con estos datos (misma numeración).
 */
import React, { useMemo, useState } from "react";
import { AlertTriangle, FilePen, RotateCcw } from "lucide-react";
import { formatPesos } from "@/lib/asistencia/dinero";
import { nombrePeriodo } from "@/lib/asistencia/fechas";
import type { Liquidacion } from "@/lib/asistencia/liquidacion";
import {
	impresoDesdeLiquidacion,
	type DatosReciboImpreso,
} from "@/lib/asistencia/reciboImpreso";
import type { EdicionRecibo, Persona, Recibo } from "@/lib/asistencia/tipos";
import { ModalFormulario, mensajeDeError } from "../carga/ui";
import {
	CamposDatos,
	EditorRenglones,
	TotalRecibo,
	VistaPreviaRecibo,
	datosDelForm,
	formDesde,
	problemaDelForm,
	type FormRecibo,
} from "./FormularioRecibo";

export default function ModalEditarRecibo({
	periodo,
	liquidacion: l,
	persona,
	recibo,
	hoy,
	onGuardar,
	onCerrar,
}: {
	periodo: string;
	liquidacion: Liquidacion;
	persona: Persona | undefined;
	recibo: Recibo | undefined;
	hoy: string;
	onGuardar: (edicion: Omit<EdicionRecibo, "editadoEn">) => Promise<void>;
	onCerrar: () => void;
}) {
	// Lo que imprimiría el cálculo automático hoy (para "Restablecer")
	const automatico = useMemo(
		() => impresoDesdeLiquidacion(l, persona, periodo, recibo?.fechaEmision ?? hoy),
		[l, persona, periodo, recibo?.fechaEmision, hoy],
	);
	const [form, setForm] = useState<FormRecibo>(() =>
		formDesde(recibo?.edicion ?? automatico),
	);
	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const datos = datosDelForm(form);
	const vistaPrevia: DatosReciboImpreso = {
		...datos,
		numeroTexto: recibo?.numeroTexto ?? null,
		fechaEmision: form.fechaEmision || hoy,
		periodo,
	};
	const problema = problemaDelForm(form);

	// Si ya estaba editado y el cálculo automático cambió desde entonces
	const calculoCambio =
		!!recibo?.edicion && recibo.totalAPagar !== l.totalAPagar;

	const guardar = async () => {
		if (problema) {
			setError(problema);
			return;
		}
		setGuardando(true);
		setError(null);
		try {
			await onGuardar(datos);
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
			titulo={`Editar recibo · ${l.nombre}`}
			subtitulo={`${nombrePeriodo(periodo)}${recibo?.numeroTexto ? ` · N° ${recibo.numeroTexto}` : " · el número se asigna al guardar"}`}
			icono={FilePen}
			error={error}
			guardando={guardando}
			onGuardar={guardar}
			textoGuardar="Guardar y generar recibo"
			ancho="sm:max-w-6xl"
		>
			<div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_auto] gap-6">
				{/* ── Formulario ── */}
				<div className="space-y-5 min-w-0">
					{calculoCambio && (
						<div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-2">
							<AlertTriangle className="w-4 h-4 shrink-0 mt-px text-amber-600" />
							<span>
								Desde tu última edición cambió el cálculo automático: antes daba{" "}
								<strong>{formatPesos(recibo.totalAPagar)}</strong>, ahora da{" "}
								<strong>{formatPesos(l.totalAPagar)}</strong>. Si querés partir de lo
								calculado, tocá “Restablecer”.
							</span>
						</div>
					)}

					<CamposDatos form={form} setForm={setForm} />

					<EditorRenglones
						form={form}
						setForm={setForm}
						accion={
							<button
								type="button"
								onClick={() => setForm((f) => ({ ...f, lineas: formDesde(automatico).lineas, nombreRecibo: automatico.nombreRecibo, dni: automatico.dni ?? "" }))}
								className="flex items-center gap-1 text-xs font-bold text-gray-500 hover:text-[#252d62]"
								title="Volver a lo que da el cálculo automático"
							>
								<RotateCcw className="w-3.5 h-3.5" /> Restablecer
							</button>
						}
					/>

					<TotalRecibo
						total={datos.total}
						nota={
							datos.total !== l.totalAPagar &&
							`Calculado automáticamente: ${formatPesos(l.totalAPagar)}`
						}
					/>

					<p className="text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-4 py-3">
						Al guardar se genera el recibo con estos datos y queda marcado como
						“Editado a mano”. El número no cambia. Si después tocás “Volver a
						generar”, se calcula de nuevo y se pierden estos cambios.
					</p>
				</div>

				{/* ── Vista previa ── */}
				<VistaPreviaRecibo datos={vistaPrevia} />
			</div>
		</ModalFormulario>
	);
}
