import * as React from "react";
import {
	Html,
	Body,
	Container,
	Text,
	Heading,
	Section,
	Hr,
	Img,
	Link,
} from "@react-email/components";

interface ReciboPersonalProps {
	nombre: string;
	numeroTexto: string;
	periodo: string; // "Noviembre 2026"
}

/** Email con el recibo de pago adjunto (la imagen va como archivo adjunto) */
export default function ReciboPersonal({
	nombre = "",
	numeroTexto = "000/00",
	periodo = "",
}: ReciboPersonalProps) {
	const baseUrl = "https://www.englishempire.com.ar";

	return (
		<Html>
			<Body
				style={{
					backgroundColor: "#f6f9fc",
					fontFamily: "HelveticaNeue,Helvetica,Arial,sans-serif",
				}}
			>
				<Container
					style={{
						backgroundColor: "#ffffff",
						padding: "40px",
						borderRadius: "8px",
						margin: "40px auto",
						maxWidth: "600px",
					}}
				>
					<Section style={{ textAlign: "center", marginBottom: "24px" }}>
						<Link href={baseUrl}>
							<Img
								src="https://res.cloudinary.com/dapiwwxv7/image/upload/v1779226666/logo_1_cxxpjg.png"
								width="180"
								height="auto"
								alt="English Empire Institute"
								style={{ margin: "0 auto", display: "block" }}
							/>
						</Link>
					</Section>

					<Heading style={{ color: "#252d62", textAlign: "center", margin: "0 0 20px" }}>
						Recibo N° {numeroTexto}
					</Heading>

					<Text style={{ color: "#333", fontSize: "16px", lineHeight: "24px" }}>
						{nombre ? `Hola ${nombre},` : "Hola,"}
					</Text>

					<Text style={{ color: "#333", fontSize: "16px", lineHeight: "24px" }}>
						Te enviamos adjunto el recibo <strong>N° {numeroTexto}</strong>{" "}
						correspondiente a <strong>{periodo}</strong>.
					</Text>

					<Text style={{ color: "#333", fontSize: "16px", lineHeight: "24px" }}>
						Si tenés alguna duda, podés responder a este correo.
					</Text>

					<Hr style={{ borderColor: "#e5e7eb", margin: "30px 0" }} />

					<Section style={{ textAlign: "center" }}>
						<Text style={{ margin: "0 0 16px", fontSize: "14px", color: "#666", lineHeight: "20px" }}>
							Atentamente,
							<br />
							<strong>English Empire Institute</strong>
						</Text>
						<Text style={{ margin: "8px 0 0", fontSize: "10px", color: "#ccc" }}>
							© {new Date().getFullYear()} English Empire Institute — Todos los
							derechos reservados
						</Text>
					</Section>
				</Container>
			</Body>
		</Html>
	);
}
