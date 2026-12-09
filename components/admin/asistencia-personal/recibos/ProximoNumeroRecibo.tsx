"use client";

/**
 * "Próximo N° de recibo": el número que va a llevar el próximo recibo nuevo del año.
 * Se actualiza solo cada vez que se genera uno y el director lo puede adelantar (por
 * ejemplo, para seguir la numeración de los recibos que se hacían antes a mano).
 */
import React, { useEffect, useState } from "react";
import { AlertCircle, Hash, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Campo,
	ModalFormulario,
	inputClase,
	mensajeDeError,
} from "@/components/admin/asistencia-personal/carga/ui";
import { formatearNumero } from "@/lib/asistencia/reciboImpreso";
import {
	anioDeRecibos,
	escucharUltimoNumeroRecibo,
	fijarProximoNumeroRecibo,
} from "@/lib/asistencia/repositorioCalendario";

export default function ProximoNumeroRecibo() {
	const anio = anioDeRecibos();
	const [ultimo, setUltimo] = useState<number | null>(null);
	const [errorCarga, setErrorCarga] = useState<string | null>(null);

	const [abierto, setAbierto] = useState(false);
	const [valor, setValor] = useState("");
	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(
		() =>
			escucharUltimoNumeroRecibo(
				anio,
				(u) => {
					setUltimo(u);
					setErrorCarga(null);
				},
				(e) => setErrorCarga(mensajeDeError(e)),
			),
		[anio],
	);

	const proximo = ultimo === null ? null : ultimo + 1;
	const nuevo = Number(valor);
	const valido = proximo !== null && Number.isInteger(nuevo) && nuevo >= proximo;

	const abrir = () => {
		setValor(proximo !== null ? String(proximo) : "");
		setError(null);
		setAbierto(true);
	};

	const guardar = async () => {
		if (!valido) return;
		setGuardando(true);
		setError(null);
		try {
			await fijarProximoNumeroRecibo(anio, nuevo);
			setAbierto(false);
		} catch (e) {
			setError(mensajeDeError(e));
		} finally {
			setGuardando(false);
		}
	};

	return (
		<>
			<div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
				<div className="flex items-center gap-3">
					<div className="p-2 rounded-lg bg-[#252d62]/10 text-[#252d62]">
						<Hash className="w-4 h-4" />
					</div>
					<div>
						<p className="text-sm text-gray-500">
							Próximo N° de recibo:{" "}
							{errorCarga ? (
								<span className="text-red-600 inline-flex items-center gap-1">
									<AlertCircle className="w-3.5 h-3.5" /> {errorCarga}
								</span>
							) : proximo === null ? (
								<Loader2 className="inline w-4 h-4 animate-spin text-gray-400" />
							) : (
								<span className="text-lg font-bold text-[#252d62]">
									{formatearNumero(proximo, anio)}
								</span>
							)}
						</p>
						<p className="text-xs text-gray-400">
							Lo lleva el próximo recibo nuevo. Volver a generar uno no cambia su
							número. Empieza de nuevo en 001 cada año.
						</p>
					</div>
				</div>
				<Button
					variant="outline"
					onClick={abrir}
					disabled={proximo === null}
					className="border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl self-start sm:self-auto"
				>
					<Pencil className="w-4 h-4 mr-1" /> Cambiar
				</Button>
			</div>

			<ModalFormulario
				abierto={abierto}
				onCerrar={() => setAbierto(false)}
				titulo="Próximo N° de recibo"
				subtitulo={`Numeración de ${anio}`}
				icono={Hash}
				error={error}
				guardando={guardando}
				puedeGuardar={valido && nuevo !== proximo}
				onGuardar={guardar}
			>
				<Campo
					label="Número del próximo recibo"
					hint={`Solo puede avanzar: los números anteriores al ${proximo ?? "—"} ya se usaron o se saltean.`}
				>
					<input
						type="number"
						min={proximo ?? 1}
						step={1}
						value={valor}
						onChange={(e) => setValor(e.target.value)}
						className={inputClase}
						autoFocus
					/>
				</Campo>
				{valido && (
					<p className="text-sm text-gray-600">
						El próximo recibo va a ser el{" "}
						<strong className="text-[#252d62]">N° {formatearNumero(nuevo, anio)}</strong>
						{nuevo > (proximo ?? 0) + 1 && (
							<>
								{" "}
								y se saltean del {proximo} al {nuevo - 1}
							</>
						)}
						. Este cambio no se puede deshacer.
					</p>
				)}
				{!valido && valor !== "" && proximo !== null && (
					<p className="text-sm text-red-600">
						Tiene que ser un número entero desde el {proximo} en adelante.
					</p>
				)}
			</ModalFormulario>
		</>
	);
}
