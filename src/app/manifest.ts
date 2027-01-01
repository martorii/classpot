import type { MetadataRoute } from "next";
import es from "@/messages/es.json";

/** Lets people add Classpot to their Home Screen, which iPhones require for alerts. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: es.Metadata.title,
    short_name: es.Metadata.title,
    start_url: "/gyms",
    display: "standalone",
    background_color: "#14532d",
    theme_color: "#14532d",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
