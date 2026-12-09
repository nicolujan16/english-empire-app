"use client";

/**
 * Editar o anular una clase particular (solo director): horario, quién la dio, monto y
 * detalle. Siempre con motivo, que queda en el historial. Anular no la borra: deja de
 * sumar al recibo.
 */
import React, { useState } from "react";
import { UserCheck } from "lucide-react";
import {
	Campo,
	CampoMotivo,
	Historial,
	Interruptor,
	ModalFormulario,
	inputClase,
	mensajeDeError,
} from "@/components/admin/asistencia-personal/carga/ui";
import {
	anularClaseParticular,
	editarClaseParticular,
} from "@/lib/asistencia/clasesParticulares";
import { formatPesos } from "@/lib/asistencia/dinero";
import { esHoraValida, fechaLarga } from "@/lib/asistencia/fechas";
import type { ClaseParticular, Persona } from "@/lib/asistencia/tipos";
import { SelectorQuienDio, leerMonto } from "./ModalAgregarClase";

export default function ModalEditarParticular({
	clase,
	personal,
	onCerrar,
}: {
	clase: ClaseParticular;
	personal: Persona[];
	onCerrar: () => void;
}) {
	const [inicio, setInicio] = useState(clase.horaInicio);
	const [fin, setFin] = useState(clase.horaFin);
	const [profesoraId, setProfesoraId] = useState(clase.profesoraId);
	const [monto, setMonto] = useState(String(clase.monto));
	const [detalle, setDetalle] = useState(clase.detalle);
	const [anular, setAnular] = useState(false);
	const [motivo, setMotivo] = useState("");
	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const montoNumero = leerMonto(monto);
	const montoValido = Number.isFinite(montoNumero) && montoNumero > 0;
	const horarioValido = esHoraValida(inicio) && esHoraValida(fin) && fin > inicio;
	const puedeGuardar =
		!!motivo.trim() && (anular || (!!profesoraId && horarioValido && montoValido));

	const guardar = async () => {
		setGuardando(true);
		setError(null);
		try {
			if (anular) await anularClaseParticular(clase, motivo.trim());
			else {
				const profesora = personal.find((p) => p.id === profesoraId);
				if (!profesora) throw new Error("Elegí quién dio la clase.");
				await editarClaseParticular(
					clase,
					{ horaInicio: inicio, horaFin: fin, profesora, monto: montoNumero, detalle },
					motivo.trim(),
				);
			}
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
			titulo="Editar clase particular"
			subtitulo={`${clase.profesoraNombre} · ${fechaLarga(clase.fecha)}`}
			icono={UserCheck}
			error={error}
			guardando={guardando}
			puedeGuardar={puedeGuardar}
			onGuardar={guardar}
			variante={anular ? "rojo" : "navy"}
			textoGuardar={anular ? "Anular clase" : "Guardar cambios"}
		>
			<Interruptor
				activo={anular}
				onChange={setAnular}
				label="Anular esta clase (no se dio o se cargó por error)"
			/>

			{!anular && (
				<>
					<div className="grid grid-cols-2 gap-4">
						<Campo label="Inicio">
							<input
								type="time"
								value={inicio}
								onChange={(e) => setInicio(e.target.value)}
								className={inputClase}
							/>
						</Campo>
						<Campo label="Fin">
							<input
								type="time"
								value={fin}
								onChange={(e) => setFin(e.target.value)}
								className={inputClase}
							/>
						</Campo>
					</div>
					<Campo label="¿Quién dio la clase?">
						<SelectorQuienDio
							valor={profesoraId}
							onChange={setProfesoraId}
							personal={personal}
							etiquetaOtras="Profesoras"
							etiquetaSecretarias="Secretarias"
							extra={personal.find((p) => p.id === clase.profesoraId)}
						/>
					</Campo>
					<div className="grid grid-cols-1 sm:grid-cols-[10rem_minmax(0,1fr)] gap-4">
						<Campo label="Monto" hint={montoValido ? formatPesos(montoNumero) : "Lo que cobra"}>
							<input
								inputMode="decimal"
								value={monto}
								onChange={(e) => setMonto(e.target.value)}
								className={`${inputClase} text-right`}
							/>
						</Campo>
						<Campo label="Detalle (opcional)" hint="Va al recibo: ej. el nombre del alumno">
							<input
								value={detalle}
								onChange={(e) => setDetalle(e.target.value)}
								className={inputClase}
							/>
						</Campo>
					</div>
				</>
			)}

			<CampoMotivo
				value={motivo}
				onChange={setMotivo}
				placeholder={anular ? "Ej.: la clase se suspendió" : "Ej.: el monto era otro"}
			/>

			<Historial items={clase.historial} />
		</ModalFormulario>
	);
}
