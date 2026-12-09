/**
 * Compartir un recibo ya generado (solo director, en el navegador).
 *
 * - Email: lo manda el servidor con la imagen guardada adjunta (/api/asistencia/recibos/enviar-email).
 * - WhatsApp: una página web no puede adjuntar una imagen a un chat. Se copia la imagen
 *   y se abre el chat con el mensaje escrito: falta pegarla (Ctrl+V) y enviar.
 * - Menú de compartir del sistema (celular y algunas computadoras): manda el archivo a
 *   la app que se elija (WhatsApp, Gmail...), si el navegador lo permite.
 */
import { auth } from "@/lib/firebaseConfig";
import { nombrePeriodo } from "./fechas";
import { primerNombre } from "./reciboImpreso";

/** Manda el recibo por email. Tira un error con un mensaje para mostrar si falla */
export async function enviarReciboPorEmail(reciboId: string, email: string): Promise<void> {
	const token = await auth.currentUser?.getIdToken();
	if (!token) throw new Error("Tu sesión venció: volvé a iniciar sesión.");
	const r = await fetch("/api/asistencia/recibos/enviar-email", {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: JSON.stringify({ reciboId, email }),
	});
	const datos = await r.json().catch(() => ({}));
	if (!r.ok || datos.ok === false)
		throw new Error(datos.mensaje ?? "No se pudo enviar el email.");
}

/**
 * Número para wa.me (Argentina): 549 + característica sin 0 + número sin 15.
 * "0380 15 425-9004" → "5493804259004". Vacío si no hay dígitos.
 * Los números de otros países tienen que escribirse con su código ("+1 ...").
 */
export function telefonoWhatsapp(telefono: string): string {
	const original = telefono.trim();
	let d = original.replace(/\D/g, "");
	if (!d) return "";
	if (d.startsWith("00")) d = d.slice(2);
	if (original.startsWith("+") && !d.startsWith("54")) return d; // otro país
	if (d.startsWith("54")) {
		d = d.slice(2);
		if (d.startsWith("9")) d = d.slice(1);
	}
	if (d.startsWith("0")) d = d.slice(1);
	// Característica (2 a 4 dígitos) + "15" + número: sacar el 15 si sobra
	if (d.length === 12) {
		const i = [2, 3, 4].find((p) => d.slice(p, p + 2) === "15");
		if (i !== undefined) d = d.slice(0, i) + d.slice(i + 2);
	}
	return `549${d}`;
}

/** Link para abrir el chat (sin número: WhatsApp pide elegir el contacto) */
export const linkWhatsapp = (numero: string, texto: string) =>
	`https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

/** El mensaje que acompaña al recibo */
export const mensajeRecibo = (nombreRecibo: string, numeroTexto: string, periodo: string) => {
	const nombre = primerNombre(nombreRecibo);
	return `${nombre ? `Hola ${nombre}!` : "Hola!"} Te paso el recibo N° ${numeroTexto} correspondiente a ${nombrePeriodo(periodo)}. English Empire Institute.`;
};

/** La imagen (data URL JPG) como archivo, para el menú de compartir */
export async function archivoDesdeDataUrl(dataUrl: string, nombre: string): Promise<File> {
	const blob = await (await fetch(dataUrl)).blob();
	return new File([blob], nombre, { type: "image/jpeg" });
}

/** ¿El navegador puede mandar este archivo a otra app (menú de compartir)? */
export const puedeCompartirArchivo = (archivo: File) =>
	typeof navigator !== "undefined" &&
	typeof navigator.canShare === "function" &&
	navigator.canShare({ files: [archivo] });

/** JPG → PNG (el portapapeles de los navegadores solo acepta PNG) */
async function pngDesdeDataUrl(dataUrl: string): Promise<Blob> {
	const img = new Image();
	img.src = dataUrl;
	await img.decode();
	const canvas = document.createElement("canvas");
	canvas.width = img.naturalWidth;
	canvas.height = img.naturalHeight;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("No se pudo preparar la imagen.");
	ctx.drawImage(img, 0, 0);
	return new Promise((ok, mal) =>
		canvas.toBlob(
			(b) => (b ? ok(b) : mal(new Error("No se pudo preparar la imagen."))),
			"image/png",
		),
	);
}

/**
 * Copia la imagen al portapapeles. Se tiene que llamar directo desde el click (sin
 * `await` antes): por eso el ClipboardItem recibe la promesa del PNG.
 * Devuelve la promesa de la copia; si el navegador no deja, falla.
 */
export function copiarImagen(dataUrl: string): Promise<void> {
	if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write)
		return Promise.reject(new Error("Este navegador no permite copiar imágenes."));
	return navigator.clipboard.write([
		new ClipboardItem({ "image/png": pngDesdeDataUrl(dataUrl) }),
	]);
}
