"use client";

import React from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { CalendarRange, Menu } from "lucide-react";
import { useAdminAuth } from "@/context/AdminAuthContext";
import Link from "next/link";
import { CICLO_POR_DEFECTO } from "@/lib/ciclos";
import { useCiclo, useRutaCiclo } from "@/lib/useCiclo";

const Header = ({
	setIsSidebarOpen,
}: {
	setIsSidebarOpen: (isOpen: boolean) => void;
}) => {
	const { adminData } = useAdminAuth();
	const ciclo = useCiclo();
	const ruta = useRutaCiclo();
	const enOtroCiclo = ciclo !== CICLO_POR_DEFECTO;

	const getInitials = (name?: string) => {
		if (!name) return "AD";
		const parts = name.trim().split(/\s+/);
		if (parts.length === 1) {
			return parts[0].charAt(0).toUpperCase();
		}
		return (
			parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
		).toUpperCase();
	};

	return (
		<header className="bg-white border-b border-gray-200 shadow-sm sticky top-0 z-2 print:hidden">
			<div className="px-8 py-4 flex items-center justify-between">
				<div className="flex gap-4 justify-center items-center">
					<button
						onClick={() => setIsSidebarOpen(true)}
						className="lg:hidden bg-gray-100 text-gray-600 rounded-md hover:bg-gray-200 transition-colors w-10 h-10 flex items-center justify-center"
					>
						<Menu className="w-6 h-6" />
					</button>
					<div>
						<h1 className="text-2xl font-bold text-[#252d62]">
							{/* Añadido un pequeño fallback por si adminData tarda en cargar */}
							Hola, {adminData?.nombre?.split(" ")[0] || "Admin"}
						</h1>
						<p className="text-sm text-gray-500 mt-0.5">
							Bienvenido al panel de administración
						</p>
					</div>
				</div>

				<Link href={ruta("/admin/configuracion")} className="flex items-center gap-4">
					<Avatar className="w-10 h-10 border-2 border-[#252d62]/20">
						<AvatarFallback className="bg-[#252d62] text-white font-bold tracking-widest text-sm">
							{getInitials(adminData?.nombre)}
						</AvatarFallback>
					</Avatar>
				</Link>
			</div>
			{/* Aviso del espacio de otro ciclo: así nadie inscribe o cobra en el año equivocado */}
			{enOtroCiclo && (
				<div className="px-8 py-2 bg-amber-50 border-t border-amber-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
					<span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
						<CalendarRange className="w-4 h-4" />
						Estás en el ciclo lectivo {ciclo}
					</span>
					<span className="text-amber-700">
						Los cursos, inscripciones y cuotas que ves y cargás son de {ciclo}.
					</span>
				</div>
			)}
		</header>
	);
};

export default Header;
