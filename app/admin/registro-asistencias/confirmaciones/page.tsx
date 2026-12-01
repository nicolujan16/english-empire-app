"use client";

import { ShieldAlert } from "lucide-react";
import Confirmaciones from "@/components/admin/asistencia-personal/confirmaciones/Confirmaciones";
import { usePermisosAsistencia } from "@/lib/asistencia/permisos";

export default function Page() {
	const { esDirector } = usePermisosAsistencia();

	if (!esDirector) {
		return (
			<div className="max-w-md mx-auto my-16 bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center">
				<div className="w-12 h-12 mx-auto mb-3 rounded-full bg-red-50 text-red-600 flex items-center justify-center">
					<ShieldAlert className="w-6 h-6" />
				</div>
				<h2 className="text-lg font-bold text-[#252d62]">Solo para el director</h2>
				<p className="text-sm text-gray-500 mt-1">
					Los pedidos de carga manual los confirma el director del instituto. Los tuyos
					los ves en Carga de datos → Registro, en el día de cada uno.
				</p>
			</div>
		);
	}

	return <Confirmaciones />;
}
