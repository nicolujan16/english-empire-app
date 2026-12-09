"use client";

/**
 * "Agregar jornada" desde el panel de un día del calendario: carga a mano la jornada
 * de una secretaria (entrada y salida) con su motivo, igual que en Carga de datos.
 * Con el repositorio de las secretarias (conConfirmacion) no se guarda: se manda como
 * pedido para que el director lo confirme.
 */
import React, { useState } from "react";
import { Briefcase, CheckCircle2 } from "lucide-react";
import { AvisoPedido } from "@/components/admin/asistencia-personal/carga/PedidosDelDia";
import {
	Campo,
	CampoMotivo,
	ModalFormulario,
	inputClase,
	mensajeDeError,
} from "@/components/admin/asistencia-personal/carga/ui";
import { esHoraValida, fechaLarga, formatMinutos } from "@/lib/asistencia/fechas";
import type { RepositorioCarga } from "@/lib/asistencia/repositorio";
import { nombreCompleto, type Persona } from "@/lib/asistencia/tipos";

const aMinutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

export default function ModalAgregarJornada({
	fecha,
	personal,
	repo,
	onCerrar,
}: {
	fecha: string;
	personal: Persona[];
	repo: RepositorioCarga;
	onCerrar: () => void;
}) {
	const pide = repo.conConfirmacion === true;
	const secretarias = personal.filter((p) => p.rol === "secretaria" && p.activo);

	const [personaId, setPersonaId] = useState(secretarias[0]?.id ?? "");
	const [entrada, setEntrada] = useState("08:00");
	const [salida, setSalida] = useState("13:00");
	const [motivo, setMotivo] = useState("");
	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [enviado, setEnviado] = useState(false);

	const horarioValido = esHoraValida(entrada) && esHoraValida(salida) && salida > entrada;
	const puedeGuardar = !!personaId && horarioValido && !!motivo.trim();

	const guardar = async () => {
		const persona = secretarias.find((p) => p.id === personaId);
		if (!persona) return setError("Elegí una secretaria.");
		setGuardando(true);
		setError(null);
		try {
			await repo.crearJornadaManual({ persona, fecha, entrada, salida, motivo: motivo.trim() });
			if (pide) setEnviado(true);
			else onCerrar();
		} catch (e) {
			setError(mensajeDeError(e));
		} finally {
			setGuardando(false);
		}
	};

	if (enviado)
		return (
			<ModalFormulario
				abierto
				onCerrar={onCerrar}
				titulo="Pedido enviado"
				subtitulo={fechaLarga(fecha)}
				icono={CheckCircle2}
				onGuardar={onCerrar}
				textoGuardar="Listo"
			>
				<p className="text-sm text-gray-600">
					El director lo va a ver en <strong>Confirmaciones</strong>. Hasta que lo confirme,
					la jornada no cuenta.
				</p>
			</ModalFormulario>
		);

	return (
		<ModalFormulario
			abierto
			onCerrar={onCerrar}
			titulo="Agregar jornada"
			subtitulo={fechaLarga(fecha)}
			icono={Briefcase}
			error={error}
			guardando={guardando}
			puedeGuardar={puedeGuardar}
			onGuardar={guardar}
			textoGuardar={pide ? "Enviar pedido" : "Agregar jornada"}
		>
			{pide && <AvisoPedido />}
			{secretarias.length === 0 ? (
				<p className="text-sm text-gray-500">No hay secretarias activas.</p>
			) : (
				<Campo label="Secretaria">
					<select
						value={personaId}
						onChange={(e) => setPersonaId(e.target.value)}
						className={inputClase}
						autoFocus
					>
						{secretarias.map((p) => (
							<option key={p.id} value={p.id}>
								{nombreCompleto(p)}
							</option>
						))}
					</select>
				</Campo>
			)}
			<div className="grid grid-cols-2 gap-4">
				<Campo label="Entrada">
					<input
						type="time"
						value={entrada}
						onChange={(e) => setEntrada(e.target.value)}
						className={inputClase}
					/>
				</Campo>
				<Campo label="Salida">
					<input
						type="time"
						value={salida}
						onChange={(e) => setSalida(e.target.value)}
						className={inputClase}
					/>
				</Campo>
			</div>
			{horarioValido ? (
				<p className="text-sm text-gray-600">
					Duración:{" "}
					<strong className="text-[#252d62]">
						{formatMinutos(aMinutos(salida) - aMinutos(entrada))}
					</strong>
				</p>
			) : (
				esHoraValida(entrada) &&
				esHoraValida(salida) && (
					<p className="text-sm text-red-600">La salida tiene que ser después de la entrada.</p>
				)
			)}
			<CampoMotivo
				value={motivo}
				onChange={setMotivo}
				label="Motivo del registro manual"
				placeholder="Ej.: se olvidó el llavero"
			/>
		</ModalFormulario>
	);
}
