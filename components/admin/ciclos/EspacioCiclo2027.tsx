"use client";

/**
 * Espacio del ciclo lectivo 2027 (/2027 en el subdominio admin).
 *
 * Lo muestra el layout de /2027 mientras los cursos e inscripciones no tengan su `ciclo`:
 * el director aplica la actualización desde acá (lib/services/ciclosServices.ts); el resto
 * del panel solo ve el aviso. Una vez aplicada, `onAplicada` deja pasar a las páginas.
 */
import { useEffect, useState } from "react";
import {
	AlertTriangle,
	CheckCircle2,
	Loader2,
	Lock,
	RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminAuth } from "@/context/AdminAuthContext";
import { CICLO_INICIAL } from "@/lib/ciclos";
import {
	aplicarMarcadoCiclo,
	leerEstadoMarcado,
	type EstadoMarcado,
} from "@/lib/services/ciclosServices";

const plural = (n: number, uno: string, varios: string) =>
	`${n.toLocaleString("es-AR")} ${n === 1 ? uno : varios}`;

const mensajeDeError = (e: unknown) => {
	const code =
		typeof e === "object" && e !== null && "code" in e
			? String((e as { code: unknown }).code)
			: "";
	if (code.includes("permission-denied"))
		return "Firestore rechazó el pedido por permisos. Puede que falte publicar las reglas nuevas (colección Ciclos).";
	if (code.includes("unavailable")) return "No hay conexión. Probá de nuevo.";
	return e instanceof Error ? e.message : "Ocurrió un error inesperado.";
};

export default function EspacioCiclo2027({ onAplicada }: { onAplicada: () => void }) {
	const { adminUser, adminData } = useAdminAuth();
	const esDirector = adminData?.esDirector === true;

	const [estado, setEstado] = useState<EstadoMarcado | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [recarga, setRecarga] = useState(0);
	const [aplicando, setAplicando] = useState(false);
	const [progreso, setProgreso] = useState<{ hechos: number; total: number } | null>(
		null,
	);

	useEffect(() => {
		let vigente = true;
		leerEstadoMarcado()
			.then((e) => {
				if (!vigente) return;
				setEstado(e);
				setError(null);
			})
			.catch((e) => vigente && setError(mensajeDeError(e)));
		return () => {
			vigente = false;
		};
	}, [recarga]);

	// Ya está aplicada (recién, o desde otra sesión): se muestra el espacio
	useEffect(() => {
		if (estado && !estado.pendiente) onAplicada();
	}, [estado, onAplicada]);

	const recargar = () => {
		setEstado(null);
		setError(null);
		setRecarga((r) => r + 1);
	};

	const aplicar = async () => {
		if (!adminUser || aplicando) return;
		setAplicando(true);
		setError(null);
		setProgreso(null);
		try {
			await aplicarMarcadoCiclo(
				{ uid: adminUser.uid, nombre: adminData?.nombre || adminUser.email || "" },
				(hechos, total) => setProgreso({ hechos, total }),
			);
			recargar();
		} catch (e) {
			setError(mensajeDeError(e));
		} finally {
			setAplicando(false);
		}
	};

	return (
		<div className="max-w-3xl mx-auto pb-20">
			<div className="mb-8">
				<h1 className="text-3xl font-bold text-[#252d62] mb-2">Ciclo lectivo 2027</h1>
				<p className="text-gray-500">
					Espacio del panel para los cursos e inscripciones del 2027.
				</p>
			</div>

			{error && (
				<div className="mb-6 flex items-start gap-3 p-4 rounded-xl bg-red-50 text-red-700 border border-red-100">
					<AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
					<div className="flex-1 text-sm">
						<p className="font-semibold">No se pudo completar</p>
						<p className="mt-0.5">{error}</p>
					</div>
					{!aplicando && (
						<Button
							variant="outline"
							onClick={recargar}
							className="border-red-200 text-red-700 hover:bg-red-100 shrink-0"
						>
							<RefreshCw className="w-4 h-4" /> Reintentar
						</Button>
					)}
				</div>
			)}

			{!estado && !error && (
				<div className="flex justify-center items-center h-64">
					<Loader2 className="w-10 h-10 animate-spin text-[#252d62]" />
				</div>
			)}

			{estado?.pendiente && (
				<div className="bg-white rounded-2xl border border-amber-100 shadow-sm overflow-hidden">
					<div className="flex items-start gap-4 p-6 bg-amber-50 border-b border-amber-100">
						<div className="w-11 h-11 rounded-full bg-white border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
							<AlertTriangle className="w-5 h-5" />
						</div>
						<div>
							<h2 className="text-lg font-bold text-amber-900">
								Actualización pendiente
							</h2>
							<p className="text-sm text-amber-800 mt-1 leading-relaxed">
								Para separar el {CICLO_INICIAL} del 2027, cada curso e inscripción
								tiene que indicar a qué ciclo lectivo pertenece. Los que ya están
								cargados todavía no tienen ese dato: hay que actualizar las
								colecciones de cursos e inscripciones con su ciclo ({CICLO_INICIAL})
								antes de usar este espacio.
							</p>
						</div>
					</div>

					<div className="p-6">
						{esDirector ? (
							<>
								<h3 className="text-sm font-bold text-[#252d62] mb-3">
									Qué hace &quot;Aplicar cambios&quot;
								</h3>
								<ul className="space-y-2.5 mb-6">
									{[
										<>
											Agrega el identificador{" "}
											<strong>ciclo {CICLO_INICIAL}</strong> a{" "}
											{plural(estado.cursosSinCiclo, "curso", "cursos")} y{" "}
											{plural(
												estado.inscripcionesSinCiclo,
												"inscripción",
												"inscripciones",
											)}{" "}
											que hoy no lo tienen.
										</>,
										<>
											No cambia nada sensible: nombres, precios, horarios,
											alumnos, cuotas y pagos quedan exactamente igual. No borra
											nada.
										</>,
										<>
											Deja registrados los ciclos: {CICLO_INICIAL} en curso y 2027
											en preparación, vacío hasta que cargues sus cursos.
										</>,
										<>
											Si se corta a mitad de camino, se puede volver a aplicar: lo
											que ya tiene su ciclo no se vuelve a tocar.
										</>,
									].map((texto, i) => (
										<li key={i} className="flex items-start gap-2.5 text-sm text-gray-700">
											<CheckCircle2 className="w-4 h-4 text-green-600 shrink-0 mt-0.5" />
											<span className="leading-relaxed">{texto}</span>
										</li>
									))}
								</ul>

								<div className="flex flex-col sm:flex-row sm:items-center gap-3">
									<Button
										onClick={aplicar}
										disabled={aplicando}
										className="bg-[#252d62] hover:bg-[#1a2046] text-white px-6 py-2.5 rounded-lg font-medium"
									>
										{aplicando ? (
											<>
												<Loader2 className="w-4 h-4 animate-spin" /> Aplicando…
											</>
										) : (
											"Aplicar cambios"
										)}
									</Button>
									{aplicando && progreso && progreso.total > 0 && (
										<p className="text-sm text-gray-500">
											{progreso.hechos.toLocaleString("es-AR")} de{" "}
											{progreso.total.toLocaleString("es-AR")} actualizados
										</p>
									)}
								</div>
							</>
						) : (
							<div className="flex items-center gap-3 p-4 rounded-xl bg-gray-50 border border-gray-100">
								<Lock className="w-5 h-5 text-gray-400 shrink-0" />
								<p className="text-sm font-semibold text-gray-600">
									Solo el director puede hacer este cambio.
								</p>
							</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
