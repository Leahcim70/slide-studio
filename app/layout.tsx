import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {title: "Slide Studio — Lokal von der Idee zur Folie", description: "Präsentationen mit lokaler KI entwerfen und als PowerPoint exportieren."};
export default function Layout({children}: Readonly<{children: React.ReactNode}>) {return <html lang="de"><body>{children}</body></html>;}
