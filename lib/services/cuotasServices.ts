import {
	collection,
	query,
	where,
	getDocs,
	addDoc,
	serverTimestamp,
	doc,
	updateDoc,
	getDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebaseConfig";
import {
	type Descuento,
	type MesCuota,
	mesesCuotasIniciales,
	mesesCuotasRetroactivas,
} from "@/lib/cuotas";
import { cursosDelCiclo } from "@/lib/ciclos";
import { esEtiquetaDelCiclo } from "@/lib/etiquetas";
import { leerCicloPorCurso } from "@/lib/services/ciclosServices";

// --- Interfaces Auxiliares ---
export interface CursoParaCuota {
	id: string;
	nombre: string;
	cuota1a10: number;
	cuota11enAdelante: number;
	inicioMes: number;
	finMes: number;
	/** Primer mes con cuota (si falta: inicioMes, como el cron) */
	mesInicioCobro?: number | null;
	/** Ciclo lectivo del curso: solo se cobran los meses de ese año */
	ciclo: number;
}

export interface AlumnoParaCuota {
	id: string;
	dni: string;
	nombre: string;
	apellido: string;
	tipo: "adulto" | "menor" | string;
	etiquetas?: string[];
}

const DESCUENTO_GRUPO_FAMILIAR: Descuento[] = [
	{
		porcentaje: 10,
		detalle: "Grupo Familiar",
	},
];

export const calcularMontoPrimerMes = (
	fecha: Date,
	cuota1a10: number,
): number => {
	return fecha.getDate() >= 15 ? cuota1a10 * 0.5 : cuota1a10;
};

// ─── Helper: Resolver descuentos por etiquetas (reutilizable) ─────────

/** Solo cuentan las etiquetas del ciclo del curso (lib/etiquetas.ts) */
const resolverDescuentosEtiquetas = async (
	alumno: AlumnoParaCuota,
	descuentosBase: Descuento[],
	ciclo: number,
): Promise<Descuento[]> => {
	const descuentosFinales = [...descuentosBase];

	if (alumno.etiquetas && alumno.etiquetas.length > 0) {
		try {
			const promesasEtiquetas = alumno.etiquetas
				.map((item: string) => {
					if (typeof item === "string")
						return getDoc(doc(db, "EtiquetasDescuento", item.trim()));
					return null;
				})
				.filter(Boolean);

			const snapsEtiquetas = await Promise.all(promesasEtiquetas);

			let maxDescCuota = 0;
			let nombreMejorEtiqueta = "";

			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			snapsEtiquetas.forEach((snapE: any) => {
				if (snapE && snapE.exists()) {
					const dataE = snapE.data();
					// Solo las etiquetas activas del ciclo del curso
					if (dataE.activa !== true) return;
					if (!esEtiquetaDelCiclo(dataE, ciclo)) return;
					const descCuota = Number(dataE.descuentoCuota) || 0;

					if (descCuota > maxDescCuota) {
						maxDescCuota = descCuota;
						nombreMejorEtiqueta = dataE.nombre || "Etiqueta Especial";
					}
				}
			});

			if (maxDescCuota > 0) {
				descuentosFinales.push({
					porcentaje: maxDescCuota,
					detalle: `${nombreMejorEtiqueta}`,
				});
			}
		} catch (error) {
			console.error("Error al procesar etiquetas en cuotasService:", error);
		}
	}

	return descuentosFinales;
};

// ─── 1. Crear Primera Cuota (y mes siguiente si aplica) ───────────────

export const crearPrimeraCuota = async (
	inscripcionId: string,
	alumno: AlumnoParaCuota,
	curso: CursoParaCuota,
	descuentosBase: Descuento[],
	incluirPrimerMes: boolean = true,
) => {
	const cuotasRef = collection(db, "Cuotas");

	// Evitar duplicados
	const qExistente = query(
		cuotasRef,
		where("inscripcionId", "==", inscripcionId),
		where("esPrimerMes", "==", true),
	);
	const snap = await getDocs(qExistente);
	if (!snap.empty) return;

	const hoy = new Date();
	const montoPrimerMes = calcularMontoPrimerMes(hoy, curso.cuota1a10);
	// Meses que el curso cobra (los de su ciclo): una inscripción anticipada no genera
	// ninguna, las genera el cron cuando arranca el cobro
	const meses = mesesCuotasIniciales(curso, hoy, incluirPrimerMes);
	if (meses.length === 0) return;

	const alumnoTipoNormalizado =
		alumno.tipo.toLowerCase() === "titular" ||
		alumno.tipo.toLowerCase() === "adulto"
			? "adulto"
			: "menor";

	// 🚀 LÓGICA DE ETIQUETAS: Buscar descuento para CUOTAS (usa helper reutilizable)
	const descuentosFinales = await resolverDescuentosEtiquetas(
		alumno,
		descuentosBase,
		curso.ciclo,
	);

	const datosComunesAlumno = {
		inscripcionId,
		alumnoId: alumno.id,
		alumnoTipo: alumnoTipoNormalizado,
		alumnoNombre: `${alumno.nombre} ${alumno.apellido}`.trim(),
		alumnoDni: alumno.dni,
		cursoId: curso.id,
		cursoNombre: curso.nombre,
		cuota1a10: curso.cuota1a10,
		cuota11enAdelante: curso.cuota11enAdelante,
		estado: "Pendiente",
		fechaPago: null,
		montoPagado: null,
		metodoPago: null,
		descuentos: descuentosFinales,
	};

	// Cuota del mes actual (si el admin eligió generarla) y, desde el día 20, la del siguiente
	await crearCuotasSiFaltan(inscripcionId, datosComunesAlumno, meses, () => montoPrimerMes);
};

/** Crea las cuotas de esos meses que la inscripción todavía no tiene */
const crearCuotasSiFaltan = async (
	inscripcionId: string,
	datosComunesAlumno: Record<string, unknown>,
	meses: MesCuota[],
	montoPrimerMes: (m: MesCuota) => number,
) => {
	const cuotasRef = collection(db, "Cuotas");
	for (const m of meses) {
		const existente = await getDocs(
			query(
				cuotasRef,
				where("inscripcionId", "==", inscripcionId),
				where("mes", "==", m.mes),
				where("anio", "==", m.anio),
			),
		);
		if (!existente.empty) continue;
		await addDoc(cuotasRef, {
			...datosComunesAlumno,
			mes: m.mes,
			anio: m.anio,
			esPrimerMes: m.esPrimerMes,
			montoPrimerMes: m.esPrimerMes ? montoPrimerMes(m) : null,
			creadoEn: serverTimestamp(),
			actualizadoEn: serverTimestamp(),
		});
	}
};

// ─── 1b. Crear Cuotas Retroactivas (inscripción de fecha pasada) ──────

export const crearCuotasRetroactivas = async (
	inscripcionId: string,
	alumno: AlumnoParaCuota,
	curso: CursoParaCuota,
	descuentosBase: Descuento[],
	fechaInscripcion: Date,
	incluirPrimerMes: boolean = true,
) => {
	const hoy = new Date();

	const alumnoTipoNormalizado =
		alumno.tipo.toLowerCase() === "titular" ||
		alumno.tipo.toLowerCase() === "adulto"
			? "adulto"
			: "menor";

	// Resolver descuentos por etiquetas
	const descuentosFinales = await resolverDescuentosEtiquetas(
		alumno,
		descuentosBase,
		curso.ciclo,
	);

	const datosComunesAlumno = {
		inscripcionId,
		alumnoId: alumno.id,
		alumnoTipo: alumnoTipoNormalizado,
		alumnoNombre: `${alumno.nombre} ${alumno.apellido}`.trim(),
		alumnoDni: alumno.dni,
		cursoId: curso.id,
		cursoNombre: curso.nombre,
		cuota1a10: curso.cuota1a10,
		cuota11enAdelante: curso.cuota11enAdelante,
		estado: "Pendiente",
		fechaPago: null,
		montoPagado: null,
		metodoPago: null,
		descuentos: descuentosFinales,
	};

	// Desde el mes de inscripción hasta el actual, solo los meses que el curso cobra en su
	// ciclo (y desde el día 20, también el siguiente)
	const meses = mesesCuotasRetroactivas(curso, fechaInscripcion, hoy, incluirPrimerMes);

	// El primer mes es proporcional solo si es el mismo mes de la inscripción; si el curso
	// arrancó después, se cobra completo
	const montoPrimerMes = (m: MesCuota) =>
		m.anio === fechaInscripcion.getFullYear() && m.mes === fechaInscripcion.getMonth() + 1
			? calcularMontoPrimerMes(fechaInscripcion, curso.cuota1a10)
			: curso.cuota1a10;

	await crearCuotasSiFaltan(inscripcionId, datosComunesAlumno, meses, montoPrimerMes);
};

// ─── 2. Aplicar Descuento al Grupo Familiar ───────────────────────────

/**
 * El grupo familiar es por ciclo lectivo: cuenta a los miembros con algún curso del ciclo
 * y solo toca las cuotas de cursos de ese ciclo.
 */
export const aplicarDescuentoAlGrupo = async (
	alumnoId: string,
	alumnoTipo: "adulto" | "menor" | string,
	tutorIdDelGrupo: string,
	aplicarMesActual: boolean = true,
	ciclo: number,
) => {
	const cicloPorCurso = await leerCicloPorCurso();
	const tieneCursoDelCiclo = (cursos: string[] | undefined) =>
		cursosDelCiclo(cursos ?? [], cicloPorCurso, ciclo).length > 0;

	const hoy = new Date();
	const mesActual = hoy.getMonth() + 1;
	const anioActual = hoy.getFullYear();
	const mesSig = hoy.getMonth() + 2 > 12 ? 1 : hoy.getMonth() + 2;
	const anioSig =
		hoy.getMonth() + 2 > 12 ? hoy.getFullYear() + 1 : hoy.getFullYear();

	const mesesAProcesar = [
		{ mes: mesSig, anio: anioSig },
		...(aplicarMesActual ? [{ mes: mesActual, anio: anioActual }] : []),
	];

	const alumnoIdsGrupo: string[] = [];
	const esMenor = alumnoTipo.toLowerCase() === "menor";

	if (!esMenor) {
		// Titular: buscar hijos con cursos activos
		const snap = await getDocs(
			query(collection(db, "Hijos"), where("tutorId", "==", alumnoId)),
		);
		for (const h of snap.docs) {
			if (tieneCursoDelCiclo(h.data().cursos)) alumnoIdsGrupo.push(h.id);
		}
	} else {
		// Menor: buscar al titular + hermanos
		const tutorSnap = await getDoc(doc(db, "Users", tutorIdDelGrupo));
		if (tutorSnap.exists() && tieneCursoDelCiclo(tutorSnap.data().cursos)) {
			alumnoIdsGrupo.push(tutorIdDelGrupo);
		}
		const hSnap = await getDocs(
			query(collection(db, "Hijos"), where("tutorId", "==", tutorIdDelGrupo)),
		);
		for (const h of hSnap.docs) {
			if (h.id !== alumnoId && tieneCursoDelCiclo(h.data().cursos)) {
				alumnoIdsGrupo.push(h.id);
			}
		}
	}

	// Actualizar las cuotas de todo el grupo
	for (const idMiembro of alumnoIdsGrupo) {
		for (const { mes, anio } of mesesAProcesar) {
			const cuotasSnap = await getDocs(
				query(
					collection(db, "Cuotas"),
					where("alumnoId", "==", idMiembro),
					where("mes", "==", mes),
					where("anio", "==", anio),
					where("estado", "==", "Pendiente"),
				),
			);

			for (const cuotaDoc of cuotasSnap.docs) {
				// Solo las cuotas de cursos de este ciclo
				if (cicloPorCurso.get(cuotaDoc.data().cursoId) !== ciclo) continue;
				const descActuales: Descuento[] = cuotaDoc.data().descuentos ?? [];
				if (descActuales.some((d) => d.detalle === "Grupo Familiar")) continue;

				await updateDoc(doc(db, "Cuotas", cuotaDoc.id), {
					descuentos: [...descActuales, ...DESCUENTO_GRUPO_FAMILIAR],
					actualizadoEn: serverTimestamp(),
				});
			}
		}
	}
};
