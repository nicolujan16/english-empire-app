"use client";

/**
 * Registro de Asistencias (personal): navegación entre Calendario, Recibos, Carga de
 * datos, Lector y llaveros y Confirmaciones.
 * El acceso al panel ya lo controla AdminGuard (app/admin/layout.tsx).
 * Recibos y Confirmaciones solo aparecen para el director; Confirmaciones con la
 * cantidad de pedidos pendientes.
 */
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Database, FileCheck2, KeyRound, ShieldCheck } from "lucide-react";
import { usePermisosAsistencia } from "@/lib/asistencia/permisos";
import { RUTA_ASISTENCIA, rutasAsistencia } from "@/lib/asistencia/rutas";
import { rutaSinCiclo } from "@/lib/ciclos";
import { useRutaCiclo } from "@/lib/useCiclo";
import { suscribirPendientes } from "@/lib/asistencia/solicitudes";

export default function RegistroAsistenciasLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const pathname = usePathname();
	// La sección es común a los ciclos: los links quedan en el espacio del ciclo actual
	const enCiclo = useRutaCiclo();
	const { verRecibos, esDirector } = usePermisosAsistencia();
	// Contador de pedidos pendientes (solo el director los confirma)
	const [pendientes, setPendientes] = useState(0);
	useEffect(() => {
		if (!esDirector) return;
		return suscribirPendientes(
			(lista) => setPendientes(lista.length),
			() => setPendientes(0),
		);
	}, [esDirector]);

	const secciones = [
		{ href: rutasAsistencia.calendario(), label: "Calendario", icono: CalendarDays },
		...(verRecibos
			? [{ href: rutasAsistencia.recibos(), label: "Recibos", icono: FileCheck2 }]
			: []),
		{ href: rutasAsistencia.carga(), label: "Carga de datos", icono: Database },
		// Todos la ven; solo el director corrige movimientos y asigna llaveros
		{ href: rutasAsistencia.lector(), label: "Lector y llaveros", icono: KeyRound },
		...(esDirector
			? [
					{
						href: rutasAsistencia.confirmaciones(),
						label: "Confirmaciones",
						icono: ShieldCheck,
						contador: pendientes,
					},
				]
			: []),
	];

	// Sin el prefijo del ciclo (y con /admin, que en el subdominio admin. llega sin él)
	const ruta = rutaSinCiclo(pathname);
	const esActiva = (href: string) =>
		href === RUTA_ASISTENCIA ? ruta === RUTA_ASISTENCIA : ruta.startsWith(href);

	return (
		<div className="-m-4 md:-m-8">
			<nav className="bg-white border-b border-gray-200 px-4 md:px-8 print:hidden">
				<ul className="flex gap-1 overflow-x-auto max-w-7xl mx-auto">
					{secciones.map(({ href, label, icono: Icono, ...resto }) => {
						const contador = ("contador" in resto ? resto.contador : 0) ?? 0;
						const activa = esActiva(href);
						return (
							<li key={href}>
								<Link
									href={enCiclo(href)}
									className={`flex items-center gap-2 px-4 py-3 text-sm whitespace-nowrap border-b-2 transition-colors ${
										activa
											? "border-[#252d62] text-[#252d62] font-semibold"
											: "border-transparent text-gray-500 hover:text-[#252d62]"
									}`}
								>
									<Icono className="w-4 h-4" />
									{label}
									{contador > 0 && (
										<span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
											{contador}
										</span>
									)}
								</Link>
							</li>
						);
					})}
				</ul>
			</nav>
			{children}
		</div>
	);
}
