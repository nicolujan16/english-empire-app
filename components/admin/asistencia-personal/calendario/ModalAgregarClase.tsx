"use client";

/**
 * "Agregar clase" desde el panel de un día del calendario. Dos opciones:
 * - De un curso: cualquier curso activo y vigente ese día, en uno de sus horarios o en
 *   otro (clase extra). Se registra como si hubiera fichado (crearClaseManual): si la
 *   dio alguien que no es titular de ese día, es reemplazo. Las secretarias mandan un
 *   pedido que confirma el director.
 * - Clase particular (solo director): horario, quién la dio y cuánto cobra por ella.
 *   Ese monto se suma a su recibo.
 */
import React, { useState } from "react";
import { BookOpen, CheckCircle2, Repeat, UserCheck } from "lucide-react";
import { AvisoPedido } from "@/components/admin/asistencia-personal/carga/PedidosDelDia";
import {
	Campo,
	CampoMotivo,
	ModalFormulario,
	Segmentado,
	inputClase,
	mensajeDeError,
} from "@/components/admin/asistencia-personal/carga/ui";
import { crearClaseParticular } from "@/lib/asistencia/clasesParticulares";
import { formatPesos } from "@/lib/asistencia/dinero";
import { diaSemanaDeFecha, esHoraValida, fechaLarga } from "@/lib/asistencia/fechas";
import type { RepositorioCarga } from "@/lib/asistencia/repositorio";
import { titularesDelDia } from "@/lib/asistencia/titulares";
import { nombreCompleto, type Curso, type Persona } from "@/lib/asistencia/tipos";

/** "1.500,50" o "1500.50" → 1500.5; vacío o inválido → NaN */
export const leerMonto = (t: string) => {
	const s = t.trim();
	if (!s) return NaN;
	return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
};

/**
 * Quién dio la clase: titulares de ese día primero, después las demás profesoras y
 * las secretarias (si no es titular, la clase de un curso queda como reemplazo).
 */
export function SelectorQuienDio({
	valor,
	onChange,
	personal,
	titularIds = [],
	etiquetaOtras = "Otras profesoras (reemplazo)",
	etiquetaSecretarias = "Secretarias (reemplazo)",
	extra,
}: {
	valor: string;
	onChange: (id: string) => void;
	personal: Persona[];
	titularIds?: string[];
	etiquetaOtras?: string;
	etiquetaSecretarias?: string;
	/** Alguien que ya no está activo pero tiene que aparecer (al editar) */
	extra?: Persona;
}) {
	const activas = personal.filter((p) => p.activo);
	const esDocente = (p: Persona) => p.rol === "profesora" || p.tambienProfesora === true;
	const titulares = activas.filter((p) => titularIds.includes(p.id));
	const otras = activas.filter((p) => esDocente(p) && !titularIds.includes(p.id));
	const secretarias = activas.filter((p) => !esDocente(p) && !titularIds.includes(p.id));
	const grupo = (label: string, lista: Persona[]) =>
		lista.length > 0 && (
			<optgroup label={label}>
				{lista.map((p) => (
					<option key={p.id} value={p.id}>
						{nombreCompleto(p)}
					</option>
				))}
			</optgroup>
		);
	return (
		<select value={valor} onChange={(e) => onChange(e.target.value)} className={inputClase}>
			<option value="" disabled>
				Elegí quién la dio
			</option>
			{extra && !activas.some((p) => p.id === extra.id) && (
				<option value={extra.id}>{nombreCompleto(extra)} (inactiva)</option>
			)}
			{grupo("Titulares del curso", titulares)}
			{grupo(etiquetaOtras, otras)}
			{grupo(etiquetaSecretarias, secretarias)}
		</select>
	);
}

type Tipo = "curso" | "particular";

export default function ModalAgregarClase({
	fecha,
	personal,
	cursos,
	repo,
	permitirParticular,
	onCerrar,
}: {
	fecha: string;
	personal: Persona[];
	cursos: Curso[];
	/** El de las secretarias manda pedidos en vez de guardar (ver solicitudes.ts) */
	repo: RepositorioCarga;
	/** Solo el director carga clases particulares (tienen monto) */
	permitirParticular: boolean;
	onCerrar: () => void;
}) {
	const pide = repo.conConfirmacion === true;
	const dia = diaSemanaDeFecha(fecha);
	const vigentes = cursos
		.filter((c) => c.activo && c.fechaInicio <= fecha && fecha <= c.fechaFin)
		.sort((a, b) => a.nombre.localeCompare(b.nombre));
	const turnosDe = (c: Curso | undefined) =>
		c
			? c.horarios
					.filter((h) => h.dia === dia)
					.sort((a, b) => a.inicio.localeCompare(b.inicio))
			: [];
	const titularesDe = (c: Curso | undefined) => (c ? titularesDelDia(c, dia) : []);

	// Arranca con un curso que tenga clase ese día, si hay
	const inicial = vigentes.find((c) => turnosDe(c).length > 0) ?? vigentes[0];
	const primerTurno = turnosDe(inicial)[0];

	const [tipo, setTipo] = useState<Tipo>("curso");
	// De un curso
	const [cursoId, setCursoId] = useState(inicial?.id ?? "");
	const [turno, setTurno] = useState(
		primerTurno ? `${primerTurno.inicio}-${primerTurno.fin}` : "otro",
	);
	// Horario libre: clase extra de un curso o clase particular
	const [inicio, setInicio] = useState("18:00");
	const [fin, setFin] = useState("19:00");
	const [profesoraId, setProfesoraId] = useState(titularesDe(inicial)[0] ?? "");
	const [motivo, setMotivo] = useState("");
	// Particular
	const [monto, setMonto] = useState("");
	const [detalle, setDetalle] = useState("");

	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [enviado, setEnviado] = useState(false);

	const curso = vigentes.find((c) => c.id === cursoId);
	const turnos = turnosDe(curso);
	const titularIds = tipo === "curso" ? titularesDe(curso) : [];
	const seraReemplazo = tipo === "curso" && !!profesoraId && !titularIds.includes(profesoraId);

	const horarioLibre = tipo === "particular" || turno === "otro";
	const [horaInicio, horaFin] = horarioLibre ? [inicio, fin] : turno.split("-");
	const horarioValido = esHoraValida(horaInicio) && esHoraValida(horaFin) && horaFin > horaInicio;
	const montoNumero = leerMonto(monto);
	const montoValido = Number.isFinite(montoNumero) && montoNumero > 0;

	const puedeGuardar =
		!!profesoraId &&
		horarioValido &&
		(tipo === "curso" ? !!curso && !!motivo.trim() : montoValido);

	const cambiarCurso = (id: string) => {
		const c = vigentes.find((x) => x.id === id);
		const t = turnosDe(c)[0];
		setCursoId(id);
		setTurno(t ? `${t.inicio}-${t.fin}` : "otro");
		setProfesoraId(titularesDe(c)[0] ?? profesoraId);
	};

	const guardar = async () => {
		const profesora = personal.find((p) => p.id === profesoraId);
		if (!profesora) return setError("Elegí quién dio la clase.");
		setGuardando(true);
		setError(null);
		try {
			if (tipo === "particular") {
				await crearClaseParticular({
					fecha,
					horaInicio,
					horaFin,
					profesora,
					monto: montoNumero,
					detalle,
				});
				onCerrar();
				return;
			}
			if (!curso) throw new Error("Elegí un curso.");
			await repo.crearClaseManual({
				curso,
				fecha,
				horaInicio,
				horaFin,
				profesora,
				motivo: motivo.trim(),
			});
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
				subtitulo={`${curso?.nombre ?? ""} · ${fechaLarga(fecha)}`}
				icono={CheckCircle2}
				onGuardar={onCerrar}
				textoGuardar="Listo"
			>
				<p className="text-sm text-gray-600">
					El director lo va a ver en <strong>Confirmaciones</strong>. Hasta que lo confirme,
					la clase no cuenta.
				</p>
			</ModalFormulario>
		);

	return (
		<ModalFormulario
			abierto
			onCerrar={onCerrar}
			titulo="Agregar clase"
			subtitulo={fechaLarga(fecha)}
			icono={tipo === "curso" ? BookOpen : UserCheck}
			error={error}
			guardando={guardando}
			puedeGuardar={puedeGuardar}
			onGuardar={guardar}
			textoGuardar={
				tipo === "particular" ? "Agregar clase particular" : pide ? "Enviar pedido" : "Agregar clase"
			}
		>
			{permitirParticular && (
				<Segmentado
					opciones={
						[
							["curso", "De un curso"],
							["particular", "Clase particular"],
						] as const
					}
					valor={tipo}
					onChange={(t) => {
						setTipo(t);
						setError(null);
						if (t === "particular") setProfesoraId("");
						else setProfesoraId(titularesDe(curso)[0] ?? "");
					}}
				/>
			)}
			{pide && tipo === "curso" && <AvisoPedido />}

			{tipo === "curso" ? (
				vigentes.length === 0 ? (
					<p className="text-sm text-gray-500">No hay cursos activos en esta fecha.</p>
				) : (
					<>
						<Campo label="Curso">
							<select
								value={cursoId}
								onChange={(e) => cambiarCurso(e.target.value)}
								className={inputClase}
							>
								{vigentes.map((c) => (
									<option key={c.id} value={c.id}>
										{c.nombre}
									</option>
								))}
							</select>
						</Campo>
						<Campo
							label="Horario"
							hint={
								turnos.length === 0
									? "Este curso no tiene clases este día: indicá el horario de la clase extra."
									: undefined
							}
						>
							<select
								value={turno}
								onChange={(e) => setTurno(e.target.value)}
								className={inputClase}
							>
								{turnos.map((t) => (
									<option key={t.inicio} value={`${t.inicio}-${t.fin}`}>
										{t.inicio} a {t.fin}
									</option>
								))}
								<option value="otro">Otro horario (clase extra)</option>
							</select>
						</Campo>
					</>
				)
			) : (
				<p className="text-sm text-gray-600">
					Una clase fuera de los cursos. Lo que pongas en <strong>monto</strong> se le
					suma tal cual al recibo de quien la dio.
				</p>
			)}

			{horarioLibre && (tipo === "particular" || vigentes.length > 0) && (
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
			)}
			{horarioLibre &&
				esHoraValida(horaInicio) &&
				esHoraValida(horaFin) &&
				!horarioValido && (
					<p className="text-sm text-red-600">El fin tiene que ser después del inicio.</p>
				)}

			{(tipo === "particular" || vigentes.length > 0) && (
				<Campo label="¿Quién dio la clase?">
					<SelectorQuienDio
						valor={profesoraId}
						onChange={setProfesoraId}
						personal={personal}
						titularIds={titularIds}
						etiquetaOtras={tipo === "curso" ? undefined : "Profesoras"}
						etiquetaSecretarias={tipo === "curso" ? undefined : "Secretarias"}
					/>
				</Campo>
			)}

			{seraReemplazo && (
				<div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl text-xs text-indigo-700 flex items-center gap-2">
					<Repeat className="w-4 h-4 shrink-0" />
					<span>
						No es titular de ese día: la clase queda como <strong>reemplazo</strong>. El valor
						de la clase se le descuenta a la titular y lo cobra quien la dio.
					</span>
				</div>
			)}

			{tipo === "particular" ? (
				<>
					<div className="grid grid-cols-1 sm:grid-cols-[10rem_minmax(0,1fr)] gap-4">
						<Campo label="Monto" hint={montoValido ? formatPesos(montoNumero) : "Lo que cobra"}>
							<input
								inputMode="decimal"
								value={monto}
								onChange={(e) => setMonto(e.target.value)}
								placeholder="Ej.: 15000"
								className={`${inputClase} text-right`}
							/>
						</Campo>
						<Campo label="Detalle (opcional)" hint="Va al recibo: ej. el nombre del alumno">
							<input
								value={detalle}
								onChange={(e) => setDetalle(e.target.value)}
								placeholder="Ej.: Juan Pérez"
								className={inputClase}
							/>
						</Campo>
					</div>
				</>
			) : (
				vigentes.length > 0 && (
					<CampoMotivo
						value={motivo}
						onChange={setMotivo}
						label={seraReemplazo ? "Motivo del cambio" : "Motivo del registro manual"}
						placeholder={
							seraReemplazo
								? "Ej.: reemplazó a la titular, que estaba enferma"
								: "Ej.: se olvidó el llavero"
						}
					/>
				)
			)}
		</ModalFormulario>
	);
}
