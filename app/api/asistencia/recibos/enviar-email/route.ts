/**
 * Enviar un recibo por email (solo director, con su ID token de Firebase Auth).
 *
 * POST { reciboId, email } → manda la imagen GUARDADA del recibo como adjunto (no una
 * que venga del navegador) y marca el recibo como enviado (enviadoEn / enviadoA).
 * Si el recibo cambió y todavía no tiene la imagen de la última versión, no se envía.
 * Sirve para los recibos de secretarias y profesoras (RecibosPersonal) y para los
 * manuales (RecibosManuales, ids "manual_...").
 */
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { nombrePeriodo } from "@/lib/asistencia/fechas";
import { primerNombre } from "@/lib/asistencia/reciboImpreso";
import { auditarServidor, autenticarDirector } from "@/lib/asistencia/servidor/autenticacion";
import { enviarCorreoRecibo } from "@/lib/services/emailServices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Mismos nombres que COL en lib/asistencia/repositorio.ts (ese archivo usa el SDK web)
const COL_RECIBOS = "RecibosPersonal";
const COL_RECIBOS_MANUALES = "RecibosManuales";
const COL_IMAGENES = "RecibosPersonalImagenes";

const PREFIJO_JPG = "data:image/jpeg;base64,";
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const error = (mensaje: string, status: number) =>
	NextResponse.json({ ok: false, mensaje }, { status });

export async function POST(req: Request) {
	const director = await autenticarDirector(req);
	if (!director) return error("Solo el director puede enviar recibos.", 403);

	const body = await req.json().catch(() => null);
	const reciboId = typeof body?.reciboId === "string" ? body.reciboId.trim() : "";
	const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
	if (!reciboId || reciboId.includes("/")) return error("Falta el recibo.", 400);
	if (!EMAIL_VALIDO.test(email)) return error("El email no es válido.", 400);

	const coleccion = reciboId.startsWith("manual_") ? COL_RECIBOS_MANUALES : COL_RECIBOS;
	const refRecibo = adminDb.collection(coleccion).doc(reciboId);
	const [snapRecibo, snapImagen] = await Promise.all([
		refRecibo.get(),
		adminDb.collection(COL_IMAGENES).doc(reciboId).get(),
	]);
	const r = snapRecibo.data();
	if (!snapRecibo.exists || !r) return error("No se encontró el recibo.", 404);

	const img = snapImagen.data();
	const imagen = typeof img?.imagen === "string" ? img.imagen : "";
	if (
		!imagen.startsWith(PREFIJO_JPG) ||
		r.imagenVersion !== r.version ||
		img?.version !== r.version
	)
		return error(
			"Este recibo todavía no tiene guardada la imagen de su última versión. Tocá “Guardar imagen” y probá de nuevo.",
			409,
		);

	const numeroTexto = typeof r.numeroTexto === "string" ? r.numeroTexto : "";
	const nombreRecibo = String(r.edicion?.nombreRecibo ?? r.nombreRecibo ?? r.nombre ?? "");
	const periodo = nombrePeriodo(String(r.periodo));

	const resultado = await enviarCorreoRecibo({
		emailDestino: email,
		nombre: primerNombre(nombreRecibo),
		numeroTexto,
		periodo,
		nombreArchivo: `Recibo ${numeroTexto.replace("/", "-")} - ${nombreRecibo}.jpg`,
		imagenBase64: imagen.slice(PREFIJO_JPG.length),
	});
	if (!resultado.success)
		return error("No se pudo enviar el email. Probá de nuevo en un rato.", 502);

	await refRecibo.update({ enviadoEn: FieldValue.serverTimestamp(), enviadoA: email });
	await auditarServidor({
		accion: "enviar_recibo_email",
		coleccion,
		docId: reciboId,
		porUid: director.uid,
		porEmail: director.email,
		detalle: { email, numero: numeroTexto, version: Number(r.version) || 0 },
	}).catch((e) => console.error("No se pudo auditar el envío del recibo:", e));

	return NextResponse.json({ ok: true });
}
