import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Boli Seller Studio",
    short_name: "Boli",
    description: "Comment-to-Checkout Live Control Panel for Instagram Sellers",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    orientation: "portrait",
  };
}