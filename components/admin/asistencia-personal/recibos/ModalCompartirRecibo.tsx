"use client";

/**
 * "Compartir recibo": por WhatsApp o por email (solo director, recibos ya generados).
 * - WhatsApp: copia la imagen y abre el chat con el mensaje escrito; falta pegarla
 *   (Ctrl+V) y enviar. Una página web no puede adjuntarla sola.
 * - Email: lo manda el servidor con la imagen guardada adjunta.
 * - Si el navegador lo permite (celular, algunas computadoras), "Otras apps" abre el
 *   menú de compartir del sistema con la imagen.
 */
import React, { useEffect, useState } from "react";
import {
	AlertCircle,
	CheckCircle2,
	Download,
	Loader2,
	Mail,
	MessageCircle,
	Send,
	Share2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { Campo, inputClase, mensajeDeError } from "@/components/admin/asistencia-personal/carga/ui";
import {
	archivoDesdeDataUrl,
	copiarImagen,
	enviarReciboPorEmail,
	linkWhatsapp,
	mensajeRecibo,
	puedeCompartirArchivo,
	telefonoWhatsapp,
} from "@/lib/asistencia/compartirRecibo";
import { fechaHoraCorta, nombrePeriodo } from "@/lib/asistencia/fechas";
import { leerImagenRecibo } from "@/lib/asistencia/repositorioCalendario";

const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Aviso = { tipo: "ok" | "error"; texto: string } | null;

function MensajeAviso({ aviso }: { aviso: Aviso }) {
	if (!aviso) return null;
	return aviso.tipo === "ok" ? (
		<p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
			<CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-px" /> {aviso.texto}
		</p>
	) : (
		<p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
			<AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {aviso.texto}
		</p>
	);
}

export default function ModalCompartirRecibo({
	reciboId,
	numeroTexto,
	nombreRecibo,
	periodo,
	emailInicial,
	telefonoInicial,
	enviadoA,
	enviadoEn,
	onCerrar,
}: {
	reciboId: string;
	numeroTexto: string;
	nombreRecibo: string;
	periodo: string;
	emailInicial: string;
	telefonoInicial: string;
	/** Último envío por email de esta versión */
	enviadoA: string | null;
	enviadoEn: Date | null;
	onCerrar: () => void;
}) {
	const nombreArchivo = `Recibo ${numeroTexto.replace("/", "-")} - ${nombreRecibo}.jpg`;
	const mensaje = mensajeRecibo(nombreRecibo, numeroTexto, periodo);

	const [imagen, setImagen] = useState<string | null>(null);
	const [archivo, setArchivo] = useState<File | null>(null);
	const [errorImagen, setErrorImagen] = useState<string | null>(null);

	const [telefono, setTelefono] = useState(telefonoInicial);
	const [avisoWhatsapp, setAvisoWhatsapp] = useState<Aviso>(null);

	const [email, setEmail] = useState(emailInicial);
	const [enviando, setEnviando] = useState(false);
	const [avisoEmail, setAvisoEmail] = useState<Aviso>(null);

	// Se comparte la imagen guardada (la misma que se descarga en "Ver detalle")
	useEffect(() => {
		let vigente = true;
		leerImagenRecibo(reciboId)
			.then(async (g) => {
				if (!g) throw new Error("Este recibo todavía no tiene la imagen guardada.");
				const f = await archivoDesdeDataUrl(g.imagen, nombreArchivo);
				if (!vigente) return;
				setImagen(g.imagen);
				setArchivo(f);
			})
			.catch((e) => vigente && setErrorImagen(mensajeDeError(e)));
		return () => {
			vigente = false;
		};
		// Se carga una sola vez por apertura (el modal se monta con key)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const numero = telefonoWhatsapp(telefono);

	// Sin await antes de copiar y abrir: el navegador solo lo permite dentro del click
	const abrirWhatsapp = () => {
		if (!imagen) return;
		setAvisoWhatsapp(null);
		const copia = copiarImagen(imagen);
		window.open(linkWhatsapp(numero, mensaje), "_blank", "noopener");
		copia.then(
			() =>
				setAvisoWhatsapp({
					tipo: "ok",
					texto: "Imagen copiada. En el chat de WhatsApp pegala con Ctrl+V y enviá.",
				}),
			() =>
				setAvisoWhatsapp({
					tipo: "error",
					texto: "No se pudo copiar la imagen. Descargala con el botón de abajo y adjuntala en el chat.",
				}),
		);
	};

	const compartirConOtraApp = async () => {
		if (!archivo) return;
		try {
			await navigator.share({ files: [archivo], title: `Recibo N° ${numeroTexto}`, text: mensaje });
		} catch (e) {
			// Cerrar el menú sin elegir nada no es un error
			if (e instanceof DOMException && e.name === "AbortError") return;
			setAvisoWhatsapp({ tipo: "error", texto: mensajeDeError(e) });
		}
	};

	const enviarEmail = async () => {
		const destino = email.trim().toLowerCase();
		if (!EMAIL_VALIDO.test(destino)) {
			setAvisoEmail({ tipo: "error", texto: "Escribí un email válido." });
			return;
		}
		setEnviando(true);
		setAvisoEmail(null);
		try {
			await enviarReciboPorEmail(reciboId, destino);
			setAvisoEmail({ tipo: "ok", texto: `Recibo enviado a ${destino}.` });
		} catch (e) {
			setAvisoEmail({ tipo: "error", texto: mensajeDeError(e) });
		} finally {
			setEnviando(false);
		}
	};

	return (
		<Dialog open onOpenChange={(o) => !o && !enviando && onCerrar()}>
			<DialogContent className="sm:max-w-[560px] p-0 gap-0 overflow-hidden rounded-2xl max-h-[92vh] flex flex-col">
				<div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100 bg-gray-50/50 shrink-0">
					<div className="bg-[#252d62] p-2 rounded-lg">
						<Share2 className="w-4 h-4 text-white" />
					</div>
					<div className="min-w-0">
						<DialogTitle className="text-lg font-bold text-[#252d62]">
							Compartir recibo N° {numeroTexto}
						</DialogTitle>
						<DialogDescription className="text-xs text-gray-500 mt-0.5">
							{nombreRecibo} · {nombrePeriodo(periodo)}
						</DialogDescription>
					</div>
				</div>

				<div className="p-6 overflow-y-auto space-y-6">
					{errorImagen ? (
						<MensajeAviso aviso={{ tipo: "error", texto: errorImagen }} />
					) : !imagen ? (
						<div className="flex items-center justify-center h-24">
							<Loader2 className="w-6 h-6 animate-spin text-[#252d62]" />
						</div>
					) : (
						<>
							{/* WhatsApp */}
							<section className="space-y-3">
								<h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
									<MessageCircle className="w-4 h-4 text-green-600" /> Por WhatsApp
								</h3>
								<Campo
									label="Teléfono"
									hint={
										numero
											? `Se abre el chat con +${numero}.`
											: "Sin teléfono, WhatsApp te pide elegir el contacto."
									}
								>
									<input
										inputMode="tel"
										value={telefono}
										onChange={(e) => setTelefono(e.target.value)}
										placeholder="Ej.: 380 425-9004"
										className={inputClase}
									/>
								</Campo>
								<div className="flex flex-wrap gap-2">
									<Button
										onClick={abrirWhatsapp}
										className="bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl"
									>
										<MessageCircle className="w-4 h-4 mr-2" /> Abrir WhatsApp
									</Button>
									{archivo && puedeCompartirArchivo(archivo) && (
										<Button
											variant="outline"
											onClick={compartirConOtraApp}
											className="border-gray-200 text-gray-700 hover:bg-gray-50 font-bold rounded-xl"
											title="Menú de compartir del sistema: manda la imagen directo a la app que elijas"
										>
											<Share2 className="w-4 h-4 mr-2" /> Otras apps
										</Button>
									)}
									<Button
										asChild
										variant="ghost"
										className="text-gray-500 hover:bg-gray-100 font-bold rounded-xl"
									>
										<a href={imagen} download={nombreArchivo}>
											<Download className="w-4 h-4 mr-2" /> Descargar
										</a>
									</Button>
								</div>
								<p className="text-xs text-gray-400">
									WhatsApp no deja que una página adjunte la imagen sola: se copia y se
									abre el chat con el mensaje escrito. Pegala (Ctrl+V) y enviá.
								</p>
								<MensajeAviso aviso={avisoWhatsapp} />
							</section>

							<hr className="border-dashed border-gray-200" />

							{/* Email */}
							<section className="space-y-3">
								<h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
									<Mail className="w-4 h-4 text-[#252d62]" /> Por email
								</h3>
								<Campo label="Email" hint="Le llega un email del instituto con el recibo adjunto.">
									<input
										type="email"
										value={email}
										onChange={(e) => setEmail(e.target.value)}
										onKeyDown={(e) => e.key === "Enter" && !enviando && enviarEmail()}
										placeholder="nombre@ejemplo.com"
										className={inputClase}
									/>
								</Campo>
								{enviadoA && !avisoEmail && (
									<p className="text-xs text-gray-500">
										Ya se envió a <strong>{enviadoA}</strong>
										{enviadoEn ? ` el ${fechaHoraCorta(enviadoEn)}` : ""}.
									</p>
								)}
								<Button
									onClick={enviarEmail}
									disabled={enviando}
									className="bg-[#252d62] hover:bg-[#1a2046] text-white font-bold rounded-xl"
								>
									{enviando ? (
										<Loader2 className="w-4 h-4 mr-2 animate-spin" />
									) : (
										<Send className="w-4 h-4 mr-2" />
									)}
									{enviando ? "Enviando..." : enviadoA ? "Enviar de nuevo" : "Enviar por email"}
								</Button>
								<MensajeAviso aviso={avisoEmail} />
							</section>
						</>
					)}
				</div>

				<div className="p-4 border-t border-gray-100 bg-white flex justify-end shrink-0">
					<Button
						variant="ghost"
						onClick={onCerrar}
						disabled={enviando}
						className="font-bold text-gray-500 hover:bg-gray-100 rounded-xl"
					>
						Cerrar
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
