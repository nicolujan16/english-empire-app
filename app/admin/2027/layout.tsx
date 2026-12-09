"use client";

/**
 * Espacio del ciclo 2027. Las páginas de esta carpeta re-exportan las de 2026: cada una
 * toma el ciclo de la URL (lib/ciclos.ts).
 * Hasta que se aplica la actualización (los cursos e inscripciones viejos con su ciclo),
 * en lugar de la página se muestra el aviso: sin ese dato no se puede separar 2026 de 2027.
 */
import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import EspacioCiclo2027 from "@/components/admin/ciclos/EspacioCiclo2027";
import { actualizacionAplicada } from "@/lib/services/ciclosServices";

export default function Ciclo2027Layout({ children }: { children: React.ReactNode }) {
	const [aplicada, setAplicada] = useState<boolean | null>(null);

	useEffect(() => {
		let vigente = true;
		actualizacionAplicada()
			.then((v) => vigente && setAplicada(v))
			// Sin permisos o sin conexión: el aviso muestra el error y deja reintentar
			.catch(() => vigente && setAplicada(false));
		return () => {
			vigente = false;
		};
	}, []);

	if (aplicada === null)
		return (
			<div className="flex justify-center items-center h-64">
				<Loader2 className="w-10 h-10 animate-spin text-[#252d62]" />
			</div>
		);

	if (!aplicada) return <EspacioCiclo2027 onAplicada={() => setAplicada(true)} />;

	return <>{children}</>;
}
