"use client";

/**
 * Si la web pública inscribe a los cursos de un ciclo (Ciclos/{ciclo}.inscripcionesWeb).
 * Con la inscripción cerrada, los cursos del ciclo no aparecen en la web y el checkout los
 * rechaza; en el panel se pueden inscribir igual. Solo el director la abre o la cierra.
 */
import { useEffect, useState } from "react";
import { Globe, Loader2 } from "lucide-react";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import { useAdminAuth } from "@/context/AdminAuthContext";
import { inscripcionWebAbierta } from "@/lib/ciclos";

export default function InscripcionWebCiclo({ ciclo }: { ciclo: number }) {
	const { adminUser, adminData } = useAdminAuth();
	const esDirector = adminData?.esDirector === true;
	const [abierta, setAbierta] = useState<boolean | null>(null);
	const [guardando, setGuardando] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(
		() =>
			onSnapshot(
				doc(db, "Ciclos", String(ciclo)),
				(snap) => setAbierta(inscripcionWebAbierta(snap.data(), ciclo)),
				() => setError("No se pudo leer el estado de la inscripción web."),
			),
		[ciclo],
	);

	const cambiar = async () => {
		if (abierta === null || !adminUser) return;
		const abrir = !abierta;
		const aviso = abrir
			? `Los cursos activos del ciclo ${ciclo} van a aparecer en la web y se van a poder pagar con Mercado Pago. ¿Abrir la inscripción?`
			: `Los cursos del ciclo ${ciclo} dejan de aparecer en la web. Desde el panel se puede seguir inscribiendo. ¿Cerrar la inscripción?`;
		if (!window.confirm(aviso)) return;
		setGuardando(true);
		setError(null);
		try {
			await setDoc(
				doc(db, "Ciclos", String(ciclo)),
				{
					anio: ciclo,
					inscripcionesWeb: abrir,
					inscripcionesWebCambiadaEn: serverTimestamp(),
					inscripcionesWebCambiadaPor: adminUser.uid,
				},
				{ merge: true },
			);
		} catch {
			setError("No se pudo guardar. Solo el director puede cambiarlo.");
		} finally {
			setGuardando(false);
		}
	};

	return (
		<div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between bg-white border border-gray-100 rounded-xl shadow-sm px-4 py-3 mb-8">
			<div className="flex items-center gap-3">
				<div className="w-9 h-9 rounded-full bg-indigo-50 text-[#252d62] flex items-center justify-center shrink-0">
					<Globe className="w-4 h-4" />
				</div>
				<div>
					<p className="text-sm font-bold text-[#252d62]">
						Inscripción por la web · {ciclo}
					</p>
					<p className="text-xs text-gray-500">
						{abierta === null
							? "Cargando…"
							: abierta
								? "Abierta: los cursos activos de este ciclo se ven en la web."
								: "Cerrada: los cursos de este ciclo no se ven en la web."}
					</p>
					{error && <p className="text-xs text-red-600 mt-0.5">{error}</p>}
				</div>
			</div>
			<div className="flex items-center gap-3">
				{abierta !== null && (
					<span
						className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
							abierta
								? "bg-green-50 text-green-700 border-green-100"
								: "bg-gray-100 text-gray-500 border-gray-200"
						}`}
					>
						{abierta ? "Abierta" : "Cerrada"}
					</span>
				)}
				{esDirector && abierta !== null && (
					<button
						onClick={cambiar}
						disabled={guardando}
						className="text-sm font-bold text-[#252d62] hover:text-[#4338ca] disabled:opacity-50 flex items-center gap-1.5"
					>
						{guardando && <Loader2 className="w-4 h-4 animate-spin" />}
						{abierta ? "Cerrar" : "Abrir"}
					</button>
				)}
			</div>
		</div>
	);
}
